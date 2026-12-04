import { ArrowRight, Scale, TrendingDown, TrendingUp, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bar as RBar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useMemo } from 'react';
import { LensSwitch, PageHead } from '../components/Layout';
import { MoneyFlow } from '../components/MoneyFlow';
import { Amount, Bar, ChartTip, Empty, Legend, Panel, useMoney } from '../components/ui';
import { budgetLines, budgetsFor, fairShare, history, inMonth, lensFilter, summarise } from '../lib/finance';
import { seriesVar } from '../lib/palette';
import { DIVISIONS } from '../lib/types';
import { monthLabel, pct, shiftMonth } from '../lib/util';
import { useStore } from '../store/store';

export default function Overview() {
  const { transactions, settings, month, lens, budgets } = useStore();
  const fmt = useMoney();
  const { members, categories } = settings;

  const scoped = useMemo(() => lensFilter(transactions, lens, settings.members), [transactions, lens]);
  const monthTx = useMemo(() => inMonth(scoped, month), [scoped, month]);
  const s = useMemo(() => summarise(monthTx, categories), [monthTx, categories]);
  const prev = useMemo(() => summarise(inMonth(scoped, shiftMonth(month, -1)), categories), [scoped, month, categories]);
  const trend = useMemo(() => history(scoped, categories, month, 6).map((h) => ({ ...h, label: monthLabel(h.month) })), [scoped, categories, month]);
  const share = useMemo(() => fairShare(inMonth(transactions, month), members), [transactions, month, members]);
  const lines = useMemo(() => budgetLines(budgetsFor(budgets, month), inMonth(transactions, month), categories, members), [budgets, transactions, month, categories, members]);

  const lensName = lens === 'all' ? 'the household' : lens === 'shared' ? 'the shared pool' : members.find((m) => m.id === lens)?.name;

  if (!transactions.length)
    return (
      <>
        <PageHead title={`Hello, ${settings.householdName}`} />
        <Panel>
          <Empty icon={<Upload size={22} />} title="Bring in your first statement" action={<Link to="/import" className="btn btn-primary">Import a statement</Link>}>
            Upload a CSV, Excel or PDF bank statement. You check each line, then the charts here fill in.
          </Empty>
        </Panel>
      </>
    );

  const donut = DIVISIONS.filter((d) => d.id !== 'income').map((d) => ({ name: d.name, value: s.byDivision[d.id], color: seriesVar(d.slot) })).filter((d) => d.value > 0);
  const topCats = [...s.byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const catBy = new Map(categories.map((c) => [c.id, c]));
  const budgetTotal = lines.reduce((a, l) => a + l.budget.amount, 0);
  const budgetUsed = lines.reduce((a, l) => a + l.actual, 0);
  const overs = lines.filter((l) => l.over > 0).sort((a, b) => b.over - a.over).slice(0, 3);

  const delta = (now: number, before: number, upIsGood: boolean) => {
    if (!before) return null;
    const d = (now - before) / before;
    const good = upIsGood ? d >= 0 : d <= 0;
    const Icon = d >= 0 ? TrendingUp : TrendingDown;
    return (
      <span className={`inline-flex items-center gap-1 text-xs font-medium ${good ? 'text-good' : 'text-bad'}`}>
        <Icon size={13} /> {pct(Math.abs(d))} vs last month
      </span>
    );
  };

  return (
    <>
      <PageHead title={monthLabel(month, true)} sub={`Where the money went for ${lensName}.`}>
        <LensSwitch />
      </PageHead>

      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <Panel title="Money flow" sub="Each person’s money on the left, where it ended up on the right. Hover a stream for the amount.">
          <MoneyFlow txns={monthTx} members={members} cats={categories} />
        </Panel>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
          {[
            { label: 'Money in', v: s.income, d: delta(s.income, prev.income, true) },
            { label: 'Spent', v: s.spent, d: delta(s.spent, prev.spent, false) },
            { label: 'Put into savings', v: s.saved, d: <span className="text-xs text-ink-2">{pct(s.savingsRate)} of income</span> },
            { label: s.left >= 0 ? 'Not yet spent' : 'Spent beyond income', v: Math.abs(s.left), d: <span className="text-xs text-ink-2">after spending and saving</span>, warn: s.left < 0 },
          ].map((k) => (
            <div key={k.label} className="panel flex flex-col justify-between p-4">
              <div className="text-[13px] font-medium text-ink-2">{k.label}</div>
              <Amount value={k.v} compact className={`mt-1 text-2xl font-semibold sm:text-[28px] ${k.warn ? 'text-bad' : ''}`} />
              <div className="mt-1">{k.d}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Six-month trend" sub="Money in, spent and saved each month">
          <Legend items={[{ label: 'Money in', color: seriesVar(6) }, { label: 'Spent', color: seriesVar(1) }, { label: 'Saved', color: seriesVar(5) }]} />
          <div className="mt-3 h-60">
            <ResponsiveContainer>
              <BarChart key={month + lens} data={trend} barGap={2} barCategoryGap="22%">
                <CartesianGrid vertical={false} strokeDasharray="2 4" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v) => fmt(v, true)} />
                <Tooltip content={<ChartTip fmt={fmt} />} />
                <RBar isAnimationActive={false} dataKey="income" name="Money in" fill={seriesVar(6)} radius={[4, 4, 0, 0]} />
                <RBar isAnimationActive={false} dataKey="spent" name="Spent" fill={seriesVar(1)} radius={[4, 4, 0, 0]} />
                <RBar isAnimationActive={false} dataKey="saved" name="Saved" fill={seriesVar(5)} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="By division" sub="Spending and saving this month">
          <div className="grid items-center gap-4 sm:grid-cols-[180px_1fr]">
            <div className="relative mx-auto h-44 w-44">
              <ResponsiveContainer>
                <PieChart>
                  <Pie key={month + lens} data={donut} dataKey="value" innerRadius="68%" outerRadius="100%" paddingAngle={2} stroke="var(--surface)" strokeWidth={2} cornerRadius={4} animationDuration={900}>
                    {donut.map((d) => <Cell key={d.name} fill={d.color} />)}
                  </Pie>
                  <Tooltip content={<ChartTip fmt={fmt} />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                <div>
                  <div className="text-xs text-ink-2">Out</div>
                  <Amount value={s.spent + s.saved} compact className="text-lg font-semibold" />
                </div>
              </div>
            </div>
            <ul className="space-y-2.5">
              {topCats.map(([id, v]) => {
                const c = catBy.get(id);
                const div = DIVISIONS.find((d) => d.id === c?.division);
                return (
                  <li key={id}>
                    <div className="mb-1 flex items-center justify-between text-[13px]">
                      <span>{c?.emoji} {c?.name ?? id}</span>
                      <span className="num font-medium">{fmt(v)}</span>
                    </div>
                    <Bar value={v} max={topCats[0][1]} color={seriesVar(div?.slot ?? 3)} />
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="mt-4"><Legend items={donut.map((d) => ({ label: d.name, color: d.color }))} /></div>
        </Panel>

        <Panel title="Fair share" sub="Shared costs this month, split by agreed percentages" action={<Link to="/share" className="btn btn-ghost btn-sm">Details <ArrowRight size={14} /></Link>}>
          <div className="space-y-3">
            {share.rows.map((r) => (
              <div key={r.member.id}>
                <div className="mb-1 flex justify-between text-[13px]">
                  <span className="flex items-center gap-1.5"><span className="dot" style={{ background: seriesVar(r.member.slot) }} />{r.member.name} · agreed {r.member.share}%</span>
                  <span><span className="num font-medium">{fmt(r.paid)}</span> <span className="text-ink-3">of {fmt(r.expected)}</span></span>
                </div>
                <Bar value={r.paid} max={Math.max(...share.rows.map((x) => Math.max(x.paid, x.expected)))} color={seriesVar(r.member.slot)} />
              </div>
            ))}
            <div className="well flex items-center gap-3 p-3 text-sm">
              <Scale size={18} className="text-brass" />
              {share.settlements.length ? (
                share.settlements.map((st) => (
                  <span key={st.from + st.to}>
                    <b>{members.find((m) => m.id === st.from)?.name}</b> owes <b>{members.find((m) => m.id === st.to)?.name}</b> <span className="num font-semibold">{fmt(st.amount)}</span>
                  </span>
                ))
              ) : (
                <span>All square this month.</span>
              )}
            </div>
          </div>
        </Panel>

        <Panel title="Budget" sub={budgetTotal ? `${fmt(budgetUsed)} of ${fmt(budgetTotal)} used` : 'No budget set yet'} action={<Link to="/budget" className="btn btn-ghost btn-sm">Open <ArrowRight size={14} /></Link>}>
          {budgetTotal ? (
            <>
              <Bar value={budgetUsed} max={budgetTotal} color="var(--pine)" over={budgetUsed > budgetTotal} />
              <h3 className="mb-2 mt-5 text-sm font-semibold">Over budget</h3>
              {overs.length ? (
                <ul className="space-y-2">
                  {overs.map((l) => (
                    <li key={l.budget.id} className="flex items-center justify-between rounded-xl bg-bad-soft px-3 py-2 text-sm">
                      <span>{l.category.emoji} {l.category.name}</span>
                      <span className="num font-semibold text-bad">+{fmt(l.over)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-xl bg-good-soft px-3 py-2 text-sm text-good">✓ Every category is within budget.</p>
              )}
            </>
          ) : (
            <Link to="/budget" className="btn btn-primary">Set a budget</Link>
          )}
        </Panel>
      </div>
    </>
  );
}
