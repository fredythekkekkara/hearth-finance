import { motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Copy, Pin, Plus, RotateCcw, Target, Trash2, Wand2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Area, Bar as RBar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHead } from '../components/Layout';
import { CategorySelect, OwnerSelect } from '../components/TxnForm';
import { ChartTip, Empty, Legend, OwnerTag, Panel, Seg, useMoney, Amount } from '../components/ui';
import { budgetKey, budgetLines, budgetsFor, burnDown, forecast, history, inMonth, unbudgeted, type BudgetLine, type MonthBudget } from '../lib/finance';
import { seriesVar } from '../lib/palette';
import { DIVISIONS, type Budget as B } from '../lib/types';
import { lastMonths, monthLabel, shiftMonth, sum, thisMonth, uid } from '../lib/util';
import { usePerms, useStore } from '../store/store';

export default function Budget() {
  const [tab, setTab] = useState<'compare' | 'forecast' | 'plan'>('compare');
  const budgets = useStore((s) => s.budgets);
  const month = useStore((s) => s.month);
  const { canWrite } = usePerms();
  const thisMonth = useMemo(() => budgetsFor(budgets, month), [budgets, month]);
  return (
    <>
      <PageHead title="Budget & forecast" sub={`Each month has its own budget. Use the month at the top to choose which one you’re looking at or editing. Shared amounts are split by your agreed percentages.`}>
        <Seg value={tab} onChange={setTab} options={[{ value: 'compare', label: 'Budget vs actual' }, { value: 'forecast', label: 'Forecast' }, ...(canWrite ? [{ value: 'plan' as const, label: 'Edit budget' }] : [])]} />
      </PageHead>
      {!thisMonth.length && tab !== 'plan' ? (
        <Panel>
          <Empty icon={<Target size={22} />} title={`No budget for ${monthLabel(month, true)}`} action={canWrite ? <button className="btn btn-primary" onClick={() => setTab('plan')}>Set this month’s budget</button> : undefined}>
            Copy last month’s budget or start from your last three months of spending, then adjust.
          </Empty>
        </Panel>
      ) : tab === 'compare' ? <Compare /> : tab === 'forecast' ? <Forecast /> : <Plan />}
    </>
  );
}

function Compare() {
  const { budgets, transactions, settings, month } = useStore();
  const fmt = useMoney();
  const { members, categories } = settings;
  const mTx = useMemo(() => inMonth(transactions, month), [transactions, month]);
  const monthBudgets = useMemo(() => budgetsFor(budgets, month), [budgets, month]);
  const lines = useMemo(() => budgetLines(monthBudgets, mTx, categories, members), [monthBudgets, mTx, categories, members]);
  const loose = useMemo(() => unbudgeted(monthBudgets, mTx), [monthBudgets, mTx]);
  const totalB = sum(lines, (l) => l.budget.amount);
  const totalA = sum(lines, (l) => l.actual);
  const totalOver = sum(lines, (l) => l.over);
  const overs = lines.filter((l) => l.over > 0).sort((a, b) => b.over - a.over);

  // Per person: their slice of the budget vs what they actually put in.
  const perPerson = members.map((m) => ({
    name: m.name,
    slot: m.slot,
    budget: sum(lines, (l) => l.expectedBy[m.id]),
    actual: sum(lines, (l) => l.paidBy[m.id]),
  }));

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Budgeted" value={totalB} />
        <Stat label="Spent against budget" value={totalA} />
        <Stat label={totalA <= totalB ? 'Still available' : 'Over in total'} value={Math.abs(totalB - totalA)} tone={totalA > totalB ? 'bad' : 'good'} />
        <Stat label="Overspend in categories" value={totalOver} tone={totalOver ? 'bad' : undefined} note={`${overs.length} of ${lines.length} categories`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Each category, budget vs actual" sub="Bars are split by who paid. The tick is the budget; anything past it is overspend.">
          <Legend items={[...members.map((m) => ({ label: m.name, color: seriesVar(m.slot) })), { label: 'Over budget', color: 'var(--status-bad)' }]} />
          <div className="mt-4 space-y-5">
            {DIVISIONS.filter((d) => lines.some((l) => l.category.division === d.id)).map((d) => (
              <div key={d.id}>
                <h3 className="mb-2 text-sm font-semibold text-ink-2">{d.name}</h3>
                <div className="space-y-3">
                  {lines.filter((l) => l.category.division === d.id).sort((a, b) => b.ratio - a.ratio).map((l) => <LineRow key={l.budget.id} l={l} />)}
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <div className="grid content-start gap-4">
          <Panel title="Who carried the budget" sub="Each person’s agreed slice (shared × percentage + their own) vs what they actually paid">
            <Legend items={[{ label: 'Budgeted slice', color: 'var(--ink-3)' }, { label: 'Actually paid', color: 'var(--pine)' }]} />
            <div className="mt-3 h-52">
              <ResponsiveContainer>
                <BarChart key={month} data={perPerson} barGap={3}>
                  <CartesianGrid vertical={false} strokeDasharray="2 4" />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} />
                  <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v) => fmt(v, true)} />
                  <Tooltip content={<ChartTip fmt={fmt} />} />
                  <RBar isAnimationActive={false} dataKey="budget" name="Budgeted slice" fill="var(--ink-3)" radius={[4, 4, 0, 0]} />
                  <RBar isAnimationActive={false} dataKey="actual" name="Actually paid" fill="var(--pine)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ul className="mt-2 space-y-1 text-sm">
              {perPerson.map((p) => (
                <li key={p.name} className="flex justify-between">
                  <span>{p.name}</span>
                  <span className={p.actual > p.budget ? 'text-bad' : 'text-good'}>
                    {p.actual > p.budget ? '▲ ' : '▼ '}<span className="num">{fmt(Math.abs(p.actual - p.budget))}</span> {p.actual > p.budget ? 'over' : 'under'} their slice
                  </span>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title="Overspend by who paid" sub="Of each category’s overspend, how much came from whom (in proportion to what they paid)">
            {overs.length ? (
              <div className="h-[max(160px,calc(var(--n)*44px))]" style={{ ['--n' as string]: overs.length }}>
                <ResponsiveContainer>
                  <BarChart key={month} layout="vertical" data={overs.map((l) => ({ name: `${l.category.emoji} ${l.category.name}`, ...Object.fromEntries(members.map((m) => [m.name, l.actual ? (l.over * l.paidBy[m.id]) / l.actual : 0])) }))} barCategoryGap="25%">
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="name" width={130} tickLine={false} axisLine={false} />
                    <Tooltip content={<ChartTip fmt={fmt} />} />
                    {members.map((m, i) => (
                      <RBar isAnimationActive={false} key={m.id} dataKey={m.name} stackId="o" fill={seriesVar(m.slot)} stroke="var(--surface)" strokeWidth={2} radius={i === members.length - 1 ? [0, 4, 4, 0] : 0} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="flex items-center gap-2 rounded-xl bg-good-soft px-3 py-2 text-sm text-good"><CheckCircle2 size={16} /> No category is over budget.</p>
            )}
          </Panel>

          {!!loose.length && (
            <Panel title="Spending without a budget" sub="Add these to your budget so nothing slips through">
              <ul className="space-y-1.5 text-sm">
                {loose.sort((a, b) => b.amount - a.amount).slice(0, 6).map((u) => {
                  const c = categories.find((x) => x.id === u.categoryId);
                  return (
                    <li key={u.categoryId + u.owner} className="flex items-center justify-between">
                      <span>{c?.emoji} {c?.name} <OwnerTag owner={u.owner} className="ml-1 text-xs text-ink-2" /></span>
                      <span className="num">{fmt(u.amount)}</span>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

function LineRow({ l }: { l: BudgetLine }) {
  const fmt = useMoney();
  const members = useStore((s) => s.settings.members);
  const scale = Math.max(l.actual, l.budget.amount) || 1;
  const budgetX = (l.budget.amount / scale) * 100;
  let x = 0;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-[13px]">
        <span className="flex min-w-0 items-center gap-2 truncate">
          {l.category.emoji} {l.category.name}
          <OwnerTag owner={l.budget.owner} className="text-xs text-ink-3" />
        </span>
        <span className="whitespace-nowrap">
          <span className="num font-semibold">{fmt(l.actual)}</span>
          <span className="text-ink-3"> / {fmt(l.budget.amount)}</span>
          {l.over > 0 && <span className="ml-1.5 inline-flex items-center gap-0.5 text-xs font-semibold text-bad"><AlertTriangle size={12} />+{fmt(l.over)}</span>}
        </span>
      </div>
      <div className="relative h-3 rounded-full bg-surface-2">
        <div className="absolute inset-0 flex overflow-hidden rounded-full">
          {members.map((m) => {
            const w = (l.paidBy[m.id] / scale) * 100;
            const start = x;
            x += w;
            // the part of this segment that sits past the budget tick turns red
            const inside = Math.max(0, Math.min(w, budgetX - start));
            return (
              <motion.div key={m.id} className="flex h-full border-r-2 border-surface last:border-r-0" initial={{ width: 0 }} animate={{ width: `${w}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}>
                <div style={{ width: w ? `${(inside / w) * 100}%` : 0, background: seriesVar(m.slot) }} />
                <div className="flex-1" style={{ background: `repeating-linear-gradient(135deg, var(--status-bad) 0 4px, color-mix(in oklab, var(--status-bad) 70%, transparent) 4px 7px)` }} />
              </motion.div>
            );
          })}
        </div>
        <div className="absolute -top-1 bottom-[-4px] w-[2px] rounded bg-ink" style={{ left: `calc(${budgetX}% - 1px)` }} title={`Budget ${fmt(l.budget.amount)}`} />
      </div>
    </div>
  );
}

function Stat({ label, value, tone, note }: { label: string; value: number; tone?: 'good' | 'bad'; note?: string }) {
  return (
    <div className="panel p-4">
      <div className="text-[13px] font-medium text-ink-2">{label}</div>
      <Amount value={value} compact className={`mt-1 block text-2xl font-semibold ${tone === 'bad' ? 'text-bad' : tone === 'good' ? 'text-good' : ''}`} />
      {note && <div className="text-xs text-ink-3">{note}</div>}
    </div>
  );
}

function Forecast() {
  const { budgets: allBudgets, transactions, settings, month } = useStore();
  const budgets = useMemo(() => budgetsFor(allBudgets, month), [allBudgets, month]);
  const fmt = useMoney();
  const { categories } = settings;
  const mTx = useMemo(() => inMonth(transactions, month), [transactions, month]);
  const expenseBudget = sum(budgets.filter((b) => categories.find((c) => c.id === b.categoryId)?.division !== 'savings'), (b) => b.amount);
  const burn = useMemo(() => burnDown(mTx, month, expenseBudget), [mTx, month, expenseBudget]);
  const fc = useMemo(() => forecast(transactions, categories, month, 6), [transactions, categories, month]);
  const isCurrent = month === thisMonth();

  const past = history(transactions, categories, month, 6).map((h) => ({ label: monthLabel(h.month), income: h.income, spent: h.spent, saved: h.saved }));
  const future = Array.from({ length: 6 }, (_, i) => ({ label: monthLabel(shiftMonth(month, i + 1)), fIncome: fc.base.income, fSpent: fc.base.spent, fSaved: fc.base.saved }));
  const series = [...past.map((p, i) => (i === past.length - 1 ? { ...p, fIncome: p.income, fSpent: p.spent, fSaved: p.saved } : p)), ...future];

  // Category view: where this month is heading
  const avg3 = (catId: string) => sum(lastMonths(shiftMonth(month, -1), 3), (m) => sum(inMonth(transactions, m).filter((t) => t.categoryId === catId && t.kind !== 'income'), (t) => t.amount)) / 3;
  const catBudget = new Map<string, number>();
  budgets.forEach((b) => catBudget.set(b.categoryId, (catBudget.get(b.categoryId) ?? 0) + b.amount));
  const heading = [...catBudget.entries()]
    .map(([id, budget]) => {
      const actual = sum(mTx.filter((t) => t.categoryId === id && t.kind !== 'income'), (t) => t.amount);
      const projected = isCurrent ? Math.max(actual, avg3(id)) : actual;
      return { id, budget, actual, projected };
    })
    .filter((r) => r.projected > r.budget * 1.02)
    .sort((a, b) => b.projected - b.budget - (a.projected - a.budget));

  const yearSave = fc.base.saved * 12;

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Panel title={isCurrent ? 'This month so far' : `${monthLabel(month, true)} spending`} sub={isCurrent ? `At this pace you’ll spend about ${fmt(burn.projected)} by month end, against a ${fmt(expenseBudget)} spending budget.` : 'Cumulative spending through the month against an even budget pace.'}>
          <Legend items={[{ label: 'Spent so far', color: seriesVar(0) }, ...(isCurrent ? [{ label: 'Projected', color: seriesVar(0), dashed: true }] : []), { label: 'Even budget pace', color: 'var(--ink-3)', dashed: true }]} />
          <div className="mt-3 h-64">
            <ResponsiveContainer>
              <ComposedChart key={month} data={burn.rows}>
                <defs>
                  <linearGradient id="burnFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--series-1)" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="var(--series-1)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} strokeDasharray="2 4" />
                <XAxis dataKey="day" tickLine={false} axisLine={false} interval={4} />
                <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v) => fmt(v, true)} />
                <Tooltip content={<ChartTip fmt={fmt} labelFmt={(d) => `Day ${d}`} />} />
                <Line dataKey="budget" name="Budget pace" stroke="var(--ink-3)" strokeDasharray="4 4" dot={false} strokeWidth={2} />
                <Area dataKey="actual" name="Spent" stroke="var(--series-1)" fill="url(#burnFill)" strokeWidth={2} animationDuration={1200} connectNulls={false} />
                {isCurrent && <Line dataKey="projected" name="Projected" stroke="var(--series-1)" strokeDasharray="5 5" dot={false} strokeWidth={2} />}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Heading over budget" sub={isCurrent ? 'Based on spending so far and your usual month' : 'Categories that ended over budget'}>
          {heading.length ? (
            <ul className="space-y-3">
              {heading.slice(0, 7).map((h) => {
                const c = categories.find((x) => x.id === h.id);
                return (
                  <li key={h.id} className="text-sm">
                    <div className="flex justify-between"><span>{c?.emoji} {c?.name}</span><span className="num font-semibold text-bad">~{fmt(h.projected - h.budget)} over</span></div>
                    <div className="text-xs text-ink-2">expect {fmt(h.projected)} · budget {fmt(h.budget)}</div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="flex items-center gap-2 rounded-xl bg-good-soft px-3 py-2 text-sm text-good"><CheckCircle2 size={16} /> Nothing is heading over budget.</p>
          )}
        </Panel>
      </div>

      <Panel title="Next six months" sub="Solid bars are real months; faded bars are the forecast from your last three months (recent months weigh more).">
        <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MiniStat label="Typical money in" v={fc.base.income} />
          <MiniStat label="Typical spending" v={fc.base.spent} />
          <MiniStat label="Typical saving" v={fc.base.saved} />
          <MiniStat label="Saved over 12 months" v={yearSave} />
        </div>
        <Legend items={[{ label: 'Money in', color: seriesVar(6) }, { label: 'Spent', color: seriesVar(1) }, { label: 'Saved', color: seriesVar(5) }]} />
        <div className="mt-3 h-64">
          <ResponsiveContainer>
            <BarChart key={month} data={series} barGap={2} barCategoryGap="20%">
              <CartesianGrid vertical={false} strokeDasharray="2 4" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} />
              <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v) => fmt(v, true)} />
              <Tooltip content={<ChartTip fmt={fmt} />} />
              <RBar isAnimationActive={false} dataKey="income" name="Money in" fill={seriesVar(6)} radius={[4, 4, 0, 0]} stackId="i" />
              <RBar isAnimationActive={false} dataKey="spent" name="Spent" fill={seriesVar(1)} radius={[4, 4, 0, 0]} stackId="s" />
              <RBar isAnimationActive={false} dataKey="saved" name="Saved" fill={seriesVar(5)} radius={[4, 4, 0, 0]} stackId="v" />
              <RBar isAnimationActive={false} dataKey="fIncome" name="Money in (forecast)" fill={seriesVar(6)} fillOpacity={0.35} radius={[4, 4, 0, 0]} stackId="i" />
              <RBar isAnimationActive={false} dataKey="fSpent" name="Spent (forecast)" fill={seriesVar(1)} fillOpacity={0.35} radius={[4, 4, 0, 0]} stackId="s" />
              <RBar isAnimationActive={false} dataKey="fSaved" name="Saved (forecast)" fill={seriesVar(5)} fillOpacity={0.35} radius={[4, 4, 0, 0]} stackId="v" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>
    </div>
  );
}

function MiniStat({ label, v }: { label: string; v: number }) {
  return (
    <div className="well p-3">
      <div className="text-xs text-ink-2">{label}</div>
      <Amount value={v} compact className="text-lg font-semibold" />
    </div>
  );
}

function Plan() {
  const { budgets, upsertBudgets, deleteBudgets, transactions, settings, month } = useStore();
  const fmt = useMoney();
  const { members, categories } = settings;
  const [scope, setScope] = useState<'month' | 'default'>('month');
  const [draft, setDraft] = useState<B>({ id: '', categoryId: 'groceries', owner: 'shared', amount: 0 });
  const [note, setNote] = useState('');
  const catBy = new Map(categories.map((c) => [c.id, c]));
  const prev = shiftMonth(month, -1);
  const label = monthLabel(month, true);

  // What the list shows: this month's budget (own lines + defaults), or the defaults themselves.
  const rows: MonthBudget[] = scope === 'month' ? budgetsFor(budgets, month) : budgets.filter((b) => !b.month).map((b) => ({ ...b, from: 'default' as const }));
  const removedThisMonth = scope === 'month' ? budgetsFor(budgets, month, true).filter((b) => b.from === 'month' && b.amount === 0 && b.base) : [];
  const ownLines = budgets.filter((b) => b.month === month);
  const flash = (t: string) => { setNote(t); setTimeout(() => setNote(''), 2500); };

  const setAmount = (row: MonthBudget, amount: number) => {
    if (amount === row.amount) return;
    if (scope === 'default' || row.from === 'month') upsertBudgets([{ id: row.id, categoryId: row.categoryId, owner: row.owner, amount, month: row.month }]);
    else upsertBudgets([{ id: uid(), categoryId: row.categoryId, owner: row.owner, amount, month }]); // first change this month: make it its own line
  };
  const remove = (row: MonthBudget) => {
    if (scope === 'default') return deleteBudgets([row.id]);
    if (row.from === 'default') return upsertBudgets([{ id: uid(), categoryId: row.categoryId, owner: row.owner, amount: 0, month }]);
    if (row.base) return upsertBudgets([{ id: row.id, categoryId: row.categoryId, owner: row.owner, amount: 0, month }]);
    deleteBudgets([row.id]);
  };
  const add = (b: B) => {
    const existing = scope === 'month' ? budgetsFor(budgets, month, true).find((x) => budgetKey(x) === budgetKey(b) && x.from === 'month') : budgets.find((x) => !x.month && budgetKey(x) === budgetKey(b));
    upsertBudgets([{ ...b, id: existing?.id ?? uid(), month: scope === 'month' ? month : undefined }]);
  };

  const copyFromPrev = () => {
    const from = budgetsFor(budgets, prev);
    if (!from.length) return flash(`${monthLabel(prev, true)} has no budget to copy.`);
    if (ownLines.length) deleteBudgets(ownLines.map((b) => b.id));
    const defaults = new Map(budgets.filter((b) => !b.month).map((b) => [budgetKey(b), b.amount]));
    // Only lines that differ from the default need their own copy; matching ones keep following the default.
    const lines = from.filter((b) => defaults.get(budgetKey(b)) !== b.amount).map((b) => ({ id: uid(), categoryId: b.categoryId, owner: b.owner, amount: b.amount, month }));
    const dropped = budgets.filter((b) => !b.month && !from.some((x) => budgetKey(x) === budgetKey(b))).map((b) => ({ id: uid(), categoryId: b.categoryId, owner: b.owner, amount: 0, month }));
    upsertBudgets([...lines, ...dropped]);
    flash(`Copied ${monthLabel(prev, true)}’s budget into ${label}.`);
  };
  const resetToDefault = () => {
    if (!confirm(`Remove ${label}’s own changes so it follows the default budget again?`)) return;
    deleteBudgets(ownLines.map((b) => b.id));
    flash(`${label} now follows the default budget.`);
  };
  const makeDefault = () => {
    if (!confirm(`Make ${label}’s budget the default for every month that hasn’t been changed?`)) return;
    const current = budgetsFor(budgets, month);
    deleteBudgets(budgets.filter((b) => !b.month || b.month === month).map((b) => b.id));
    upsertBudgets(current.map((b) => ({ id: uid(), categoryId: b.categoryId, owner: b.owner, amount: b.amount })));
    flash(`${label}’s budget is now the default.`);
  };

  const suggestFromHistory = () => {
    const months = lastMonths(shiftMonth(month, -1), 3);
    const totals = new Map<string, number>();
    for (const t of transactions) {
      if ((t.kind !== 'expense' && t.kind !== 'saving') || !months.includes(t.date.slice(0, 7))) continue;
      const k = t.categoryId + '|' + t.owner;
      totals.set(k, (totals.get(k) ?? 0) + t.amount);
    }
    const existing = new Set(rows.map(budgetKey));
    const out: B[] = [];
    totals.forEach((v, k) => {
      if (existing.has(k)) return;
      const [categoryId, owner] = k.split('|');
      const avg = v / 3;
      if (avg < 5) return;
      out.push({ id: uid(), categoryId, owner, amount: Math.ceil(avg / 5) * 5, month: scope === 'month' ? month : undefined });
    });
    upsertBudgets(out);
    flash(out.length ? `Added ${out.length} lines from your last three months.` : 'Every category you spent on already has a budget.');
  };

  const sharedTotal = sum(rows.filter((b) => b.owner === 'shared'), (b) => b.amount);
  const total = sum(rows, (b) => b.amount);

  return (
    <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
      <Panel
        title={scope === 'month' ? `Budget for ${label}` : 'Default budget'}
        sub={scope === 'month' ? `Changes here apply to ${label} only. Lines marked “default” follow the default until you change them.` : 'Used by every month that hasn’t been changed. Months with their own changes keep them.'}
        action={<Seg size="sm" value={scope} onChange={setScope} options={[{ value: 'month', label: 'This month' }, { value: 'default', label: 'Default' }]} />}
      >
        <div className="mb-3 flex flex-wrap gap-2">
          {scope === 'month' && <button className="btn btn-ghost btn-sm" onClick={copyFromPrev}><Copy size={14} /> Copy from {monthLabel(prev)}</button>}
          <button className="btn btn-ghost btn-sm" onClick={suggestFromHistory}><Wand2 size={14} /> Fill from last 3 months</button>
          {scope === 'month' && ownLines.length > 0 && <button className="btn btn-ghost btn-sm" onClick={resetToDefault}><RotateCcw size={14} /> Reset to default</button>}
          {scope === 'month' && rows.length > 0 && <button className="btn btn-ghost btn-sm" onClick={makeDefault}><Pin size={14} /> Use as default</button>}
        </div>
        {note && <p className="mb-3 rounded-xl bg-good-soft px-3 py-2 text-sm text-good">{note}</p>}

        <form className="well mb-4 grid gap-2 p-3 sm:grid-cols-[1.4fr_1fr_110px_auto]" onSubmit={(e) => { e.preventDefault(); if (draft.amount > 0) { add(draft); setDraft({ ...draft, amount: 0 }); } }}>
          <CategorySelect value={draft.categoryId} onChange={(id) => setDraft({ ...draft, categoryId: id, owner: ['home', 'auto'].includes(catBy.get(id)!.division) ? 'shared' : draft.owner })} />
          <OwnerSelect value={draft.owner} onChange={(v) => setDraft({ ...draft, owner: v })} />
          <input className="field num" type="number" min={0} inputMode="decimal" placeholder="Amount" value={draft.amount || ''} onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })} aria-label="Amount" />
          <button className="btn btn-primary" disabled={!(draft.amount > 0)}><Plus size={16} /> Add</button>
        </form>

        {!rows.length && <p className="py-4 text-center text-sm text-ink-2">{scope === 'month' ? `No budget for ${label} yet. Copy last month’s, fill from your spending, or add lines above.` : 'No default budget yet.'}</p>}
        {DIVISIONS.filter((d) => rows.some((b) => catBy.get(b.categoryId)?.division === d.id)).map((d) => (
          <div key={d.id} className="mb-4">
            <h3 className="mb-1 flex justify-between text-sm font-semibold text-ink-2"><span>{d.name}</span><span className="num">{fmt(sum(rows.filter((b) => catBy.get(b.categoryId)?.division === d.id), (b) => b.amount))}</span></h3>
            <ul className="divide-y divide-line/70">
              {rows.filter((b) => catBy.get(b.categoryId)?.division === d.id).map((b) => {
                const c = catBy.get(b.categoryId)!;
                return (
                  <li key={b.id + month + scope} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{c.emoji} {c.name}</span>
                      {scope === 'month' && (
                        b.from === 'month'
                          ? <span className="text-xs text-brass">{label} only{b.base ? ` · default ${fmt(b.base.amount)}` : ''}</span>
                          : <span className="text-xs text-ink-3">default</span>
                      )}
                    </span>
                    <OwnerTag owner={b.owner} className="hidden w-28 text-xs text-ink-2 sm:inline-flex" />
                    <input className="field num !h-9 !w-28 text-right" type="number" min={0} defaultValue={b.amount} onBlur={(e) => setAmount(b, Number(e.target.value))} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label={`${c.name} budget`} />
                    <button className="btn btn-ghost btn-icon btn-sm" onClick={() => remove(b)} aria-label={`Remove ${c.name}${scope === 'month' ? ` for ${label}` : ''}`} title={scope === 'month' ? `Remove for ${label} only` : 'Remove from the default'}><Trash2 size={14} /></button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {removedThisMonth.length > 0 && (
          <div className="mt-2 rounded-xl bg-surface-2 p-3 text-sm">
            <div className="mb-1 font-semibold text-ink-2">Left out of {label}</div>
            <ul className="space-y-1">
              {removedThisMonth.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2">
                  <span>{catBy.get(b.categoryId)?.emoji} {catBy.get(b.categoryId)?.name} <span className="text-ink-3">· default {fmt(b.base!.amount)}</span></span>
                  <button className="btn btn-ghost btn-sm" onClick={() => deleteBudgets([b.id])}><RotateCcw size={13} /> Put back</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {rows.length > 0 && <div className="mt-2 flex justify-between border-t border-line pt-3 text-sm font-semibold"><span>Total</span><span className="num">{fmt(total)}</span></div>}
      </Panel>

      <Panel title="How the shared budget splits" sub={`Shared budget ${fmt(sharedTotal)}${scope === 'month' ? ` in ${label}` : ' by default'}, by your agreed percentages. Change them under Fair share.`}>
        <ul className="space-y-3">
          {members.filter((m) => m.role !== 'viewer' || rows.some((b) => b.owner === m.id)).map((m) => {
            const own = sum(rows.filter((b) => b.owner === m.id), (b) => b.amount);
            const fromShared = (sharedTotal * m.share) / 100;
            return (
              <li key={m.id} className="well p-3">
                <div className="flex items-center justify-between font-semibold"><span className="flex items-center gap-2"><span className="dot" style={{ background: seriesVar(m.slot) }} />{m.name}</span><span className="num">{fmt(fromShared + own)}</span></div>
                <div className="mt-1 text-xs text-ink-2">{m.share}% of shared = {fmt(fromShared)} · own budget {fmt(own)}</div>
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}
