import { TRANSFER, type Budget, type Category, type Division, type Goal, type Member, type Owner, type Txn } from './types';
import { daysInMonth, lastMonths, monthKey, sum, thisMonth } from './util';

export const inMonth = (txns: Txn[], m: string) => txns.filter((t) => t.date.startsWith(m));

/**
 * Spending paid straight from a joint account (paidBy 'shared') is credited to the people who funded
 * the account that month, in proportion to what each paid in. With no deposits that month, the agreed split is used.
 * Returns a list where every payer is a person, so fair share, budgets and charts work unchanged.
 */
export function attributePool(txns: Txn[], members: Member[]): Txn[] {
  if (!txns.some((t) => t.paidBy === 'shared')) return txns;
  const byMonth = new Map<string, Record<string, number>>();
  for (const t of txns) {
    if (t.categoryId !== TRANSFER.pool || t.kind !== 'transfer') continue;
    const m = t.date.slice(0, 7);
    const rec = byMonth.get(m) ?? {};
    rec[t.paidBy] = (rec[t.paidBy] ?? 0) + t.amount;
    byMonth.set(m, rec);
  }
  const payers = members.filter((m) => m.role !== 'viewer' && m.share > 0);
  const out: Txn[] = [];
  for (const t of txns) {
    if (t.paidBy !== 'shared' || t.kind === 'transfer') {
      out.push(t);
      continue;
    }
    const dep = byMonth.get(t.date.slice(0, 7));
    const total = dep ? Object.values(dep).reduce((a, b) => a + b, 0) : 0;
    const weights = total > 0 ? Object.entries(dep!).map(([id, v]) => [id, v / total] as const) : payers.map((m) => [m.id, m.share / 100] as const);
    if (!weights.length) {
      out.push(t);
      continue;
    }
    for (const [id, w] of weights) if (w > 0) out.push({ ...t, id: `${t.id}~${id}`, paidBy: id, amount: t.amount * w });
  }
  return out;
}

export const isSpend = (t: Txn) => t.kind === 'expense';
export const isSharedOutflow = (t: Txn) => t.owner === 'shared' && (t.kind === 'expense' || t.kind === 'saving');

export interface MonthSummary {
  income: number;
  spent: number;
  saved: number;
  left: number;
  savingsRate: number;
  byDivision: Record<Division, number>;
  byCategory: Map<string, number>;
}

export function summarise(txns: Txn[], cats: Category[]): MonthSummary {
  const catDiv = new Map(cats.map((c) => [c.id, c.division]));
  const byDivision: Record<Division, number> = { home: 0, auto: 0, personal: 0, savings: 0, income: 0 };
  const byCategory = new Map<string, number>();
  let income = 0, spent = 0, saved = 0;
  for (const t of txns) {
    if (t.kind === 'income') income += t.amount;
    else if (t.kind === 'expense') spent += t.amount;
    else if (t.kind === 'saving') saved += t.amount;
    else continue;
    const d = catDiv.get(t.categoryId) ?? 'personal';
    byDivision[d] += t.amount;
    if (t.kind !== 'income') byCategory.set(t.categoryId, (byCategory.get(t.categoryId) ?? 0) + t.amount);
  }
  const left = income - spent - saved;
  return { income, spent, saved, left, savingsRate: income > 0 ? saved / income : 0, byDivision, byCategory };
}

/** Restrict to what a lens sees: everything, only the shared pool, or one person's world. */
export function lensFilter(txns: Txn[], lens: 'all' | 'shared' | string, members: Member[] = []) {
  if (lens === 'all') return txns;
  if (lens !== 'shared' && members.length) txns = attributePool(txns, members);
  if (lens === 'shared') return txns.filter((t) => t.owner === 'shared');
  // A person's view: their income, their personal spending, and their contributions to the shared pool.
  return txns.filter((t) => t.owner === lens || (t.owner === 'shared' && t.paidBy === lens));
}

export interface ShareRow {
  member: Member;
  expected: number;
  paid: number;
  balance: number; // + paid more than fair share, − paid less
}

export const SETTLE = 'settle-up';
/** A settle-up payment: paidBy = who paid, owner = who received. */
export const isSettlement = (t: Txn) => t.kind === 'transfer' && t.categoryId === SETTLE;

export function fairShare(txns: Txn[], members: Member[]) {
  txns = attributePool(txns, members);
  const shared = txns.filter(isSharedOutflow);
  const settles = txns.filter(isSettlement);
  const total = sum(shared, (t) => t.amount);
  const rows: ShareRow[] = members.map((m) => {
    const paid =
      sum(shared.filter((t) => t.paidBy === m.id), (t) => t.amount) +
      sum(settles.filter((t) => t.paidBy === m.id), (t) => t.amount) -
      sum(settles.filter((t) => t.owner === m.id), (t) => t.amount);
    const expected = (total * m.share) / 100;
    return { member: m, expected, paid, balance: paid - expected };
  });
  return { total, rows, settlements: settle(rows) };
}

/** Fewest transfers that square everyone up. */
export function settle(rows: ShareRow[]) {
  const cred = rows.filter((r) => r.balance > 0.5).map((r) => ({ id: r.member.id, v: r.balance })).sort((a, b) => b.v - a.v);
  const debt = rows.filter((r) => r.balance < -0.5).map((r) => ({ id: r.member.id, v: -r.balance })).sort((a, b) => b.v - a.v);
  const out: { from: string; to: string; amount: number }[] = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const amt = Math.min(debt[i].v, cred[j].v);
    out.push({ from: debt[i].id, to: cred[j].id, amount: amt });
    debt[i].v -= amt;
    cred[j].v -= amt;
    if (debt[i].v < 0.5) i++;
    if (cred[j].v < 0.5) j++;
  }
  return out;
}

export interface BudgetLine {
  budget: Budget;
  category: Category;
  actual: number;
  /** Actual split by who paid — what each person really put in. */
  paidBy: Record<string, number>;
  /** What each person should carry of the budget (budget × share for shared lines). */
  expectedBy: Record<string, number>;
  over: number;
  ratio: number;
}

export const budgetKey = (b: Pick<Budget, 'categoryId' | 'owner'>) => `${b.categoryId}|${b.owner}`;

export interface MonthBudget extends Budget {
  /** Where this month's figure comes from. */
  from: 'month' | 'default';
  /** The default line it overrides, if any. */
  base?: Budget;
}

/**
 * The budget that applies to one month: that month's own lines, plus default lines for every
 * category + owner the month hasn't set. Lines set to 0 for the month are left out.
 */
export function budgetsFor(budgets: Budget[], month: string, keepZero = false): MonthBudget[] {
  const own = new Map(budgets.filter((b) => b.month === month).map((b) => [budgetKey(b), b]));
  const defaults = budgets.filter((b) => !b.month);
  const out: MonthBudget[] = [];
  for (const d of defaults) {
    const o = own.get(budgetKey(d));
    if (o) {
      own.delete(budgetKey(d));
      if (o.amount > 0 || keepZero) out.push({ ...o, from: 'month', base: d });
    } else out.push({ ...d, from: 'default' });
  }
  for (const o of own.values()) if (o.amount > 0 || keepZero) out.push({ ...o, from: 'month' });
  return out;
}

export function budgetLines(budgets: Budget[], txns: Txn[], cats: Category[], members: Member[]): BudgetLine[] {
  txns = attributePool(txns, members);
  const catById = new Map(cats.map((c) => [c.id, c]));
  return budgets
    .filter((b) => catById.has(b.categoryId))
    .map((b) => {
      const rel = txns.filter(
        (t) => t.categoryId === b.categoryId && (t.kind === 'expense' || t.kind === 'saving') && t.owner === b.owner,
      );
      const actual = sum(rel, (t) => t.amount);
      const paidBy: Record<string, number> = {};
      const expectedBy: Record<string, number> = {};
      for (const m of members) {
        paidBy[m.id] = sum(rel.filter((t) => t.paidBy === m.id), (t) => t.amount);
        expectedBy[m.id] = b.owner === 'shared' ? (b.amount * m.share) / 100 : b.owner === m.id ? b.amount : 0;
      }
      return {
        budget: b,
        category: catById.get(b.categoryId)!,
        actual,
        paidBy,
        expectedBy,
        over: Math.max(0, actual - b.amount),
        ratio: b.amount > 0 ? actual / b.amount : actual > 0 ? Infinity : 0,
      };
    });
}

/** Spending on categories that have no budget for that owner — the blind spots. */
export function unbudgeted(budgets: Budget[], txns: Txn[]) {
  const keys = new Set(budgets.map((b) => b.categoryId + '|' + b.owner));
  const out = new Map<string, number>();
  for (const t of txns) {
    if (t.kind !== 'expense') continue;
    const k = t.categoryId + '|' + t.owner;
    if (!keys.has(k)) out.set(k, (out.get(k) ?? 0) + t.amount);
  }
  return [...out.entries()].map(([k, v]) => {
    const [categoryId, owner] = k.split('|');
    return { categoryId, owner: owner as Owner, amount: v };
  });
}

/** Daily cumulative spend for a month, plus a straight run-rate projection to month end. */
export function burnDown(txns: Txn[], m: string, budgetTotal: number) {
  const days = daysInMonth(m);
  const isCurrent = m === thisMonth();
  const today = isCurrent ? new Date().getDate() : days;
  const daily = new Array(days).fill(0);
  for (const t of txns) if (t.kind === 'expense') daily[Number(t.date.slice(8, 10)) - 1] += t.amount;
  let run = 0;
  const spentToDate = sum(daily.slice(0, today), (v) => v);
  const rate = today > 0 ? spentToDate / today : 0;
  return {
    projected: isCurrent ? spentToDate + rate * (days - today) : spentToDate,
    rows: daily.map((v, i) => {
      run += v;
      const day = i + 1;
      return {
        day,
        actual: day <= today ? run : null,
        projected: isCurrent && day >= today ? spentToDate + rate * (day - today) : null,
        budget: (budgetTotal * day) / days,
      };
    }),
  };
}

/** Per-month totals over a window, for trends and forecasting. */
export function history(txns: Txn[], cats: Category[], end: string, n: number) {
  return lastMonths(end, n).map((m) => ({ month: m, ...summarise(inMonth(txns, m), cats) }));
}

/** Next-N-month forecast: weighted average of the last 3 months, recent months weighted heavier. */
export function forecast(txns: Txn[], cats: Category[], from: string, n: number) {
  const hist = history(txns, cats, from, 3).filter((h) => h.income || h.spent);
  const w = [1, 2, 3].slice(-hist.length);
  const wsum = sum(w, (x) => x) || 1;
  const avg = (f: (h: (typeof hist)[number]) => number) => hist.reduce((a, h, i) => a + f(h) * w[i], 0) / wsum;
  const base = { income: avg((h) => h.income), spent: avg((h) => h.spent), saved: avg((h) => h.saved) };
  return { base, months: n };
}

export function goalBalance(goal: Goal, txns: Txn[]) {
  const moved = sum(
    txns.filter((t) => t.goalId === goal.id),
    (t) => (t.kind === 'saving' ? t.amount : t.kind === 'transfer' || t.kind === 'income' ? -t.amount : 0),
  );
  return goal.startAmount + moved;
}

export function goalPace(goal: Goal, txns: Txn[]) {
  const months = lastMonths(thisMonth(), 3);
  const recent = txns.filter((t) => t.goalId === goal.id && t.kind === 'saving' && months.includes(monthKey(t.date)));
  const perMonth = sum(recent, (t) => t.amount) / 3;
  const balance = goalBalance(goal, txns);
  const remaining = Math.max(0, goal.target - balance);
  const monthsToGo = perMonth > 0 ? Math.ceil(remaining / perMonth) : Infinity;
  return { balance, perMonth, remaining, monthsToGo };
}

/** Contribution shares proportional to the last 3 months of income. */
export function sharesFromIncome(txns: Txn[], members: Member[]) {
  const months = lastMonths(thisMonth(), 3);
  const inc = members.map((m) =>
    sum(txns.filter((t) => t.kind === 'income' && t.paidBy === m.id && months.includes(monthKey(t.date))), (t) => t.amount),
  );
  const total = sum(inc, (v) => v);
  if (!total) return null;
  const raw = inc.map((v) => Math.round((v / total) * 100));
  raw[0] += 100 - sum(raw, (v) => v);
  return raw;
}
