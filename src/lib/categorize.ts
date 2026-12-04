import { KEYWORDS } from './defaults';
import { isTransferCat, TRANSFER, type BankAccount, type Category, type Kind, type Member, type Owner, type Rule, type Txn } from './types';
import { merchantKey, normalise } from './util';

export interface Suggestion {
  categoryId: string;
  kind: Kind;
  owner: Owner;
  confidence: 'rule' | 'keyword' | 'guess';
}

/**
 * Suggest a category for one statement line.
 * Order: your learned rules → keyword dictionary → sign-based fallback.
 */
export function suggest(
  description: string,
  signedAmount: number,
  rules: Rule[],
  categories: Category[],
  paidBy: string,
): Suggestion {
  const text = normalise(description);
  const key = merchantKey(description);
  const byId = new Map(categories.map((c) => [c.id, c]));

  const rule =
    rules.find((r) => r.match === key) ??
    rules.filter((r) => r.match.length >= 3 && text.includes(r.match)).sort((a, b) => b.match.length - a.match.length)[0];
  if (rule && isTransferCat(rule.categoryId)) {
    return { categoryId: rule.categoryId, kind: 'transfer', owner: rule.owner ?? paidBy, confidence: 'rule' };
  }
  if (rule && byId.has(rule.categoryId)) {
    const cat = byId.get(rule.categoryId)!;
    return {
      categoryId: rule.categoryId,
      kind: rule.kind ?? kindFor(cat, signedAmount),
      owner: rule.owner ?? ownerFor(cat, paidBy),
      confidence: 'rule',
    };
  }

  const padded = ` ${text} `;
  let best: { id: string; len: number } | null = null;
  for (const [catId, words] of Object.entries(KEYWORDS)) {
    if (!byId.has(catId)) continue;
    for (const w of words) {
      if (padded.includes(w.toLowerCase()) && (!best || w.length > best.len)) best = { id: catId, len: w.length };
    }
  }
  if (best) {
    const cat = byId.get(best.id)!;
    // An incoming amount can't be groceries — unless it's a refund; keep it simple.
    if (signedAmount > 0 && cat.division !== 'income' && cat.division !== 'savings') {
      return { categoryId: 'refund', kind: 'income', owner: paidBy, confidence: 'guess' };
    }
    return { categoryId: best.id, kind: kindFor(cat, signedAmount), owner: ownerFor(cat, paidBy), confidence: 'keyword' };
  }

  if (signedAmount > 0) return { categoryId: 'other-income', kind: 'income', owner: paidBy, confidence: 'guess' };
  return { categoryId: 'other', kind: 'expense', owner: paidBy, confidence: 'guess' };
}

export function kindFor(cat: Category, signedAmount: number): Kind {
  if (cat.division === 'income') return 'income';
  if (cat.division === 'savings') return signedAmount > 0 ? 'transfer' : 'saving';
  return 'expense';
}

/** Home and car costs default to the shared pool; personal ones to whoever paid. */
export function ownerFor(cat: Category, paidBy: string): Owner {
  return cat.division === 'home' || cat.division === 'auto' ? 'shared' : paidBy;
}

/** Likely duplicates: same date, same amount, similar description. */
export function isDuplicate(t: Pick<Txn, 'date' | 'amount' | 'description'>, existing: Txn[]) {
  const k = merchantKey(t.description);
  return existing.some(
    (e) => e.date === t.date && Math.abs(e.amount - t.amount) < 0.005 && merchantKey(e.description) === k,
  );
}

/* ------------------------------------------------------------------ transfers */

export interface LineContext {
  /** The account this statement belongs to. */
  account: BankAccount;
  accounts: BankAccount[];
  members: Member[];
  rules: Rule[];
  categories: Category[];
}

export interface Classified {
  categoryId: string;
  kind: Kind;
  paidBy: string;
  owner: Owner;
  goalId?: string;
  confidence: 'rule' | 'keyword' | 'guess' | 'transfer' | 'ai';
  /** Why we think so, in plain words. */
  reason?: string;
}

const TRANSFER_CUE = /\b(to|from|trf|tfr|xfer|transfer|transferred|sent|received|payment|pay|instant|sepa|neft|imps|upi|rtgs|faster|giro|revolut|wise|zelle|venmo|paypal|bizum|standing order|s\/o)\b/i;
const CARD_PAYMENT = /credit ?card (payment|repayment|bill)|card (repayment|bill payment)|\bcc (payment|bill)\b|\bamex\b|barclaycard|\bmbna\b|capital one|payment received.*thank|thank you for your payment/i;
const GENERIC_TRANSFER = /\b(transfer|trf|tfr|xfer|own account|internal|between accounts|top.?up|topup)\b/i;
const INCOME_WORDS = /salary|payroll|wages|pension|dividend|interest|refund|cashback|reversal/i;

const hintsOf = (a: BankAccount) => a.hints.split(',').map((h) => h.trim().toLowerCase()).filter((h) => h.length >= 3);
const personOf = (a: BankAccount) => a.owner; // member id or 'shared'

/** What a transfer between `from` (giver's side) and `to` means. */
function transferBetween(fromOwner: Owner, toOwner: Owner, to?: BankAccount): Omit<Classified, 'confidence'> {
  if (to?.kind === 'savings' && fromOwner === toOwner) {
    return { categoryId: 'saving', kind: 'saving', paidBy: fromOwner, owner: toOwner, goalId: to.goalId, reason: `Moved into ${to.name}, counted as saving` };
  }
  if (fromOwner === toOwner) return { categoryId: TRANSFER.own, kind: 'transfer', paidBy: fromOwner, owner: toOwner, reason: 'Between own accounts' };
  if (toOwner === 'shared') return { categoryId: TRANSFER.pool, kind: 'transfer', paidBy: fromOwner, owner: 'shared', reason: 'Paid into the joint account' };
  if (fromOwner === 'shared') return { categoryId: TRANSFER.own, kind: 'transfer', paidBy: 'shared', owner: toOwner, reason: 'Taken out of the joint account' };
  return { categoryId: TRANSFER.family, kind: 'transfer', paidBy: fromOwner, owner: toOwner, reason: 'Family transfer' };
}

/**
 * Classify one statement line: transfers first (other accounts, family names, card repayments),
 * then your learned rules, then the shop keyword list.
 */
export function classify(description: string, signed: number, ctx: LineContext): Classified {
  const raw = description.toLowerCase();
  const me = personOf(ctx.account);
  const incoming = signed > 0;

  // 1. Another known account named on the line (bank, nickname, last digits)
  const other = ctx.accounts.find((a) => a.id !== ctx.account.id && hintsOf(a).some((h) => raw.includes(h)));
  if (other) {
    const t = incoming ? transferBetween(personOf(other), me) : transferBetween(me, personOf(other), other);
    if (other.kind === 'card') Object.assign(t, { categoryId: TRANSFER.own, kind: 'transfer', paidBy: me, owner: me, goalId: undefined, reason: `Paying off ${other.name}` });
    return { ...t, confidence: 'transfer', reason: `${t.reason} (${other.name})` };
  }

  // 2. A family member's name with a transfer word ("To ANNA THOMAS", "From Fredy")
  if (TRANSFER_CUE.test(raw)) {
    const who = ctx.members.find((m) => {
      const first = m.name.trim().split(/\s+/)[0]?.toLowerCase();
      return first && first.length >= 3 && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(raw);
    });
    if (who) {
      const t = incoming ? transferBetween(who.id, me) : transferBetween(me, who.id, ctx.accounts.find((a) => a.owner === who.id));
      return { ...t, confidence: 'transfer', reason: `${t.reason} (${who.name})` };
    }
  }

  // 3. Credit card repayments move money between your own accounts
  if (CARD_PAYMENT.test(raw) || (ctx.account.kind === 'card' && incoming)) {
    return { categoryId: TRANSFER.own, kind: 'transfer', paidBy: me, owner: me, confidence: 'transfer', reason: 'Credit card repayment' };
  }

  // 4 + 5. Learned rules and shop keywords
  const s = suggest(description, signed, ctx.rules, ctx.categories, me);
  if (s.confidence !== 'guess' || INCOME_WORDS.test(raw)) {
    const owner = s.kind === 'transfer' && !isTransferCat(s.categoryId) ? me : s.owner;
    return { ...s, owner, paidBy: s.categoryId === TRANSFER.family && incoming ? s.owner : me };
  }

  // 6. Looks like a transfer but we can't tell where to: neutral, flagged for review
  if (GENERIC_TRANSFER.test(raw) || (incoming && TRANSFER_CUE.test(raw))) {
    return { categoryId: TRANSFER.own, kind: 'transfer', paidBy: me, owner: me, confidence: 'guess', reason: 'Looks like a transfer. Check where it went.' };
  }
  return { ...s, paidBy: me };
}

/**
 * The other side of a transfer already saved from another statement: same amount, within 4 days,
 * involving this statement's owner in the right direction, from a different account.
 */
export function findCounterpart(date: string, signed: number, account: BankAccount, existing: Txn[], used: Set<string>) {
  const amount = Math.abs(signed);
  const me = account.owner;
  const day = Date.parse(date);
  return existing.find((t) => {
    if (used.has(t.id) || t.link || (t.kind !== 'transfer' && t.kind !== 'saving')) return false;
    if (t.account === account.id || Math.abs(t.amount - amount) > 0.005) return false;
    if (Math.abs(Date.parse(t.date) - day) > 4 * 864e5) return false;
    return signed > 0 ? t.owner === me : t.paidBy === me;
  });
}

/** The family's accounts. Until someone adds their own, everyone who pays in gets a "main account". */
export function accountsOf(settings: { accounts?: BankAccount[]; members: Member[] }): BankAccount[] {
  if (settings.accounts?.length) return settings.accounts;
  return settings.members
    .filter((m) => m.role !== 'viewer')
    .map((m) => ({ id: `main-${m.id}`, name: `${m.name}’s main account`, owner: m.id, kind: 'current' as const, hints: '' }));
}

/** A transfer line from this statement's point of view: with my own accounts, the joint account, or a family member. */
export function transferLine(party: 'own' | 'joint' | string, signed: number, me: string) {
  const incoming = signed > 0;
  const t = (categoryId: string, paidBy: string, owner: string) => ({ categoryId, kind: 'transfer' as const, paidBy, owner, goalId: undefined });
  if (party === 'own') return t(TRANSFER.own, me, me);
  if (party === 'joint') return incoming ? t(TRANSFER.own, 'shared', me) : t(TRANSFER.pool, me, 'shared');
  if (me === 'shared') return incoming ? t(TRANSFER.pool, party, 'shared') : t(TRANSFER.own, 'shared', party);
  return incoming ? t(TRANSFER.family, party, me) : t(TRANSFER.family, me, party);
}
