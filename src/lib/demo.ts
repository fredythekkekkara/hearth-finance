import type { Budget, Goal, Member, Txn } from './types';
import { lastMonths, thisMonth, uid, daysInMonth } from './util';
import { fairShare, inMonth, SETTLE } from './finance';

/** Six months of believable sample data so every chart has something to show. */
export function demoData(members: Member[]) {
  const [a, b] = members;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const jitter = (v: number, p = 0.25) => Math.round(v * (1 - p + rnd() * p * 2) * 100) / 100;

  const goals: Goal[] = [
    { id: 'g-house', name: 'House deposit', owner: 'shared', target: 40000, startAmount: 12500, deadline: '2028-06', emoji: '🏡' },
    { id: 'g-trip', name: 'Japan trip', owner: 'shared', target: 6000, startAmount: 1800, deadline: '2027-09', emoji: '🗾' },
    { id: 'g-a', name: 'Emergency fund', owner: a.id, target: 8000, startAmount: 4200, emoji: '🛟' },
    ...(b ? [{ id: 'g-b', name: 'New laptop', owner: b.id, target: 2200, startAmount: 600, emoji: '💻' } as Goal] : []),
  ];

  const tx: Txn[] = [];
  const now = thisMonth();
  const today = new Date().getDate();
  const add = (m: string, day: number, description: string, amount: number, categoryId: string, kind: Txn['kind'], paidBy: string, owner: string, goalId?: string) => {
    if (m === now && day > today) return;
    const d = Math.min(day, daysInMonth(m));
    tx.push({
      id: uid(), date: `${m}-${String(d).padStart(2, '0')}`, description, amount, categoryId, kind, paidBy, owner, goalId,
      source: 'demo', createdAt: new Date().toISOString(),
    });
  };
  const who = () => (b && rnd() < 0.8 ? b.id : a.id);

  for (const m of lastMonths(now, 7)) {
    add(m, 25, 'ACME Corp payroll', jitter(3900, 0.02), 'salary', 'income', a.id, a.id);
    if (b) add(m, 28, 'Northwind Ltd salary', jitter(3100, 0.02), 'salary', 'income', b.id, b.id);
    add(m, 1, 'Rent - Greenway Lettings', 1850, 'rent', 'expense', a.id, 'shared');
    add(m, 4, 'Electric Ireland DD', jitter(120), 'utilities', 'expense', b?.id ?? a.id, 'shared');
    add(m, 9, 'Bord Gais Energy', jitter(70), 'utilities', 'expense', a.id, 'shared');
    add(m, 12, 'Virgin Media broadband', 55, 'internet', 'expense', b?.id ?? a.id, 'shared');
    add(m, 3, 'Netflix.com', 17.99, 'subscriptions', 'expense', a.id, 'shared');
    add(m, 3, 'Spotify Family', 20.99, 'subscriptions', 'expense', b?.id ?? a.id, 'shared');
    for (let w = 0; w < 4; w++) {
      add(m, 2 + w * 7, rnd() < 0.5 ? 'TESCO STORES 3321' : 'LIDL IRELAND', jitter(105), 'groceries', 'expense', who(), 'shared');
      add(m, 5 + w * 7, 'Circle K fuel', jitter(62), 'fuel', 'expense', who(), 'shared');
      add(m, 6 + w * 7, 'Starbucks', jitter(6.5), 'dining-personal', 'expense', a.id, a.id);
      if (b) add(m, 4 + w * 7, 'Insomnia Coffee', jitter(5.8), 'dining-personal', 'expense', b.id, b.id);
    }
    add(m, 15, 'AXA Car insurance', 78, 'car-insurance', 'expense', a.id, 'shared');
    add(m, 18, 'Trattoria Da Marco', jitter(85), 'dining-shared', 'expense', who(), 'shared');
    if (rnd() < 0.4) add(m, 20, 'Kwik Fit service', jitter(240), 'car-service', 'expense', b?.id ?? a.id, 'shared');
    if (rnd() < 0.6) add(m, 14, 'IKEA Dublin', jitter(140, 0.6), 'household', 'expense', who(), 'shared');
    add(m, 11, 'ZARA', jitter(90, 0.6), 'clothing', 'expense', a.id, a.id);
    if (b) add(m, 16, 'Penneys', jitter(70, 0.6), 'clothing', 'expense', b.id, b.id);
    add(m, 8, 'Flyefit gym', 40, 'fun', 'expense', a.id, a.id);
    if (b) add(m, 21, 'Boots pharmacy', jitter(32), 'personal-care', 'expense', b.id, b.id);
    if (b) add(m, 19, 'Steam games', jitter(25, 0.7), 'fun', 'expense', b.id, b.id);
    add(m, 22, 'Uber trip', jitter(22), 'transport', 'expense', a.id, a.id);
    // savings
    add(m, 26, 'Transfer to house fund', 600, 'saving', 'saving', a.id, 'shared', 'g-house');
    if (b) add(m, 28, 'Transfer to house fund', 400, 'saving', 'saving', b.id, 'shared', 'g-house');
    add(m, 27, 'Japan trip pot', 250, 'saving', 'saving', b?.id ?? a.id, 'shared', 'g-trip');
    add(m, 26, 'Emergency vault', 200, 'saving', 'saving', a.id, a.id, 'g-a');
    if (b) add(m, 29, 'Laptop pot', 120, 'saving', 'saving', b.id, b.id, 'g-b');
  }

  // Square up at the end of each finished month, the way a couple would.
  for (const m of lastMonths(now, 7).slice(0, -1)) {
    for (const s of fairShare(inMonth(tx, m), members).settlements) {
      tx.push({ id: uid(), date: `${m}-${daysInMonth(m)}`, description: 'Settle up', amount: Math.round(s.amount * 100) / 100, kind: 'transfer', categoryId: SETTLE, paidBy: s.from, owner: s.to, source: 'demo', createdAt: new Date().toISOString() });
    }
  }

  const bud = (categoryId: string, owner: string, amount: number): Budget => ({ id: uid(), categoryId, owner, amount });
  const budgets: Budget[] = [
    bud('rent', 'shared', 1850),
    bud('utilities', 'shared', 180),
    bud('internet', 'shared', 60),
    bud('groceries', 'shared', 420),
    bud('subscriptions', 'shared', 40),
    bud('household', 'shared', 100),
    bud('dining-shared', 'shared', 80),
    bud('fuel', 'shared', 230),
    bud('car-insurance', 'shared', 78),
    bud('car-service', 'shared', 60),
    bud('saving', 'shared', 1250),
    bud('clothing', a.id, 80),
    bud('dining-personal', a.id, 30),
    bud('fun', a.id, 50),
    bud('transport', a.id, 25),
    ...(b ? [bud('clothing', b.id, 60), bud('dining-personal', b.id, 25), bud('fun', b.id, 30), bud('personal-care', b.id, 35)] : []),
  ];

  return { transactions: tx, budgets, goals, rules: [] };
}
