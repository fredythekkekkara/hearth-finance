import { KEYWORDS } from './defaults';
import type { Category, Kind, Owner, Rule, Txn } from './types';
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
