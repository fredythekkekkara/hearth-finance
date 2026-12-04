import { motion } from 'motion/react';
import { ArrowRight, Handshake, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Bar as RBar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHead } from '../components/Layout';
import { Amount, ChartTip, Legend, Panel, useMoney } from '../components/ui';
import { fairShare, inMonth, isSharedOutflow, SETTLE, sharesFromIncome } from '../lib/finance';
import { seriesVar } from '../lib/palette';
import { daysInMonth, lastMonths, monthLabel, sum, thisMonth, uid } from '../lib/util';
import { usePerms, useStore } from '../store/store';

export default function FairShare() {
  const { transactions, settings, month, setShares: saveShares, addTxns } = useStore();
  const { canManage, canWrite } = usePerms();
  const fmt = useMoney();
  const { members, categories } = settings;
  const [shares, setShares] = useState(members.map((m) => m.share));
  useEffect(() => setShares(members.map((m) => m.share)), [members]);
  const dirty = shares.some((s, i) => s !== members[i].share);
  const valid = sum(shares, (s) => s) === 100;

  const mTx = useMemo(() => inMonth(transactions, month), [transactions, month]);
  const fs = useMemo(() => fairShare(mTx, members), [mTx, members]);
  const months = lastMonths(month, 6);

  const pctHistory = months.map((m) => {
    const r = fairShare(inMonth(transactions, m), members);
    return { label: monthLabel(m), ...Object.fromEntries(r.rows.map((x) => [x.member.name, r.total ? (x.paid / r.total) * 100 : 0])) };
  });
  let run = Object.fromEntries(members.map((m) => [m.id, 0]));
  const balanceHistory = months.map((m) => {
    const r = fairShare(inMonth(transactions, m), members);
    run = Object.fromEntries(r.rows.map((x) => [x.member.id, run[x.member.id] + x.balance]));
    return { label: monthLabel(m), ...Object.fromEntries(members.map((mm) => [mm.name, run[mm.id]])) };
  });

  const byCat = useMemo(() => {
    const shared = mTx.filter(isSharedOutflow);
    const ids = [...new Set(shared.map((t) => t.categoryId))];
    return ids
      .map((id) => {
        const c = categories.find((x) => x.id === id);
        const row: Record<string, number | string> = { name: `${c?.emoji ?? ''} ${c?.name ?? id}` };
        let total = 0;
        for (const m of members) {
          const v = sum(shared.filter((t) => t.categoryId === id && t.paidBy === m.id), (t) => t.amount);
          row[m.name] = v;
          total += v;
        }
        return { ...row, total };
      })
      .sort((a, b) => (b.total as number) - (a.total as number));
  }, [mTx, categories, members]);

  const settleUp = (from: string, to: string, amount: number) => {
    addTxns([{ id: uid(), date: month === thisMonth() ? new Date().toISOString().slice(0, 10) : `${month}-${daysInMonth(month)}`, description: `Settle up`, amount: Math.round(amount * 100) / 100, kind: 'transfer', categoryId: SETTLE, paidBy: from, owner: to, source: 'manual', createdAt: new Date().toISOString() }]);
  };

  const setShare = (i: number, v: number) => {
    const next = [...shares];
    next[i] = Math.max(0, Math.min(100, Math.round(v)));
    if (members.length === 2) next[1 - i] = 100 - next[i];
    setShares(next);
  };
  const fromIncome = () => {
    const s = sharesFromIncome(transactions, members);
    if (s) setShares(s);
  };
  const maxBar = Math.max(1, ...fs.rows.map((r) => Math.max(r.paid, r.expected)));

  return (
    <>
      <PageHead title="Fair share" sub="Shared costs and shared savings are split by the percentages you agree. Here’s what each of you should have paid, what you did pay, and how to square up." />

      <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
        <Panel title="Our agreement" sub="Who funds what share of the shared pool">
          <div className="space-y-5">
            {members.map((m, i) => (
              <div key={m.id}>
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-2 font-semibold"><span className="dot" style={{ background: seriesVar(m.slot) }} />{m.name}</span>
                  <span className="flex items-center gap-1">
                    <input type="number" className="field num !h-9 !w-20 text-right" min={0} max={100} value={shares[i]} onChange={(e) => setShare(i, Number(e.target.value))} aria-label={`${m.name} share`} disabled={!canManage} />
                    <span className="text-ink-2">%</span>
                  </span>
                </div>
                <input type="range" min={0} max={100} value={shares[i]} onChange={(e) => setShare(i, Number(e.target.value))} className="w-full" style={{ accentColor: `var(--series-${m.slot + 1})` }} aria-label={`${m.name} share slider`} disabled={!canManage} />
              </div>
            ))}
            <div className="flex h-4 overflow-hidden rounded-full">
              {members.map((m, i) => (
                <motion.div key={m.id} className="h-full border-r-2 border-surface last:border-0" style={{ background: seriesVar(m.slot) }} animate={{ width: `${shares[i]}%` }} transition={{ type: 'spring', bounce: 0.15 }} />
              ))}
            </div>
            {!valid && <p className="text-sm text-bad">The shares add up to {sum(shares, (s) => s)}%. They need to make 100%.</p>}
            <div className="flex flex-wrap gap-2">
              {canManage ? (
                <>
                  <button className="btn btn-ghost btn-sm" onClick={fromIncome}><Wand2 size={14} /> Match our incomes</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => { const payers = members.filter((m) => m.role !== 'viewer'); setShares(members.map((m) => { const j = payers.indexOf(m); return j < 0 ? 0 : Math.floor(100 / payers.length) + (j === 0 ? 100 % payers.length : 0); })); }}>Split evenly</button>
                  <button className="btn btn-primary btn-sm ml-auto" disabled={!dirty || !valid} onClick={() => saveShares(Object.fromEntries(members.map((m, i) => [m.id, shares[i]])))}>Save agreement</button>
                </>
              ) : (
                <p className="text-sm text-ink-2">Only people allowed to manage the family can change the split.</p>
              )}
            </div>
            <p className="text-xs text-ink-2">“Match our incomes” sets each share to that person’s part of the last three months’ income, so higher earners carry more.</p>
          </div>
        </Panel>

        <Panel title={`${monthLabel(month, true)}: who paid what`} sub={<>Shared costs and savings this month: <span className="num font-semibold text-ink">{fmt(fs.total)}</span></>}>
          <div className="space-y-4">
            {fs.rows.map((r) => (
              <div key={r.member.id}>
                <div className="mb-1.5 flex items-end justify-between">
                  <span className="font-semibold">{r.member.name}</span>
                  {Math.abs(r.balance) < 0.5 ? (
                    <span className="text-sm font-semibold text-good">✓ paid their share</span>
                  ) : (
                    <span className={`text-sm font-semibold ${r.balance >= 0 ? 'text-good' : 'text-bad'}`}>
                      {r.balance >= 0 ? '▲ paid ' : '▼ short by '}<span className="num">{fmt(Math.abs(r.balance))}</span>{r.balance >= 0 ? ' extra' : ''}
                    </span>
                  )}
                </div>
                <div className="relative h-7 rounded-lg bg-surface-2">
                  <motion.div className="absolute inset-y-0 left-0 rounded-lg" style={{ background: seriesVar(r.member.slot) }} initial={{ width: 0 }} animate={{ width: `${(r.paid / maxBar) * 100}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
                  <div className="absolute -bottom-1 -top-1 w-[2px] bg-ink" style={{ left: `${(r.expected / maxBar) * 100}%` }} />
                </div>
                <div className="mt-1 flex justify-between text-xs text-ink-2">
                  <span>paid <span className="num">{fmt(r.paid)}</span></span>
                  <span>fair share ({r.member.share}%) <span className="num">{fmt(r.expected)}</span></span>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 rounded-2xl bg-pine p-4 text-on-pine">
            <div className="flex items-center gap-2 text-sm opacity-80"><Handshake size={16} /> To square up this month</div>
            {fs.settlements.length ? (
              fs.settlements.map((s) => (
                <div key={s.from + s.to} className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-lg font-semibold">
                    {members.find((m) => m.id === s.from)?.name} <ArrowRight size={18} /> {members.find((m) => m.id === s.to)?.name}
                    <Amount value={s.amount} className="ml-1 text-brass" />
                  </div>
                  {canWrite && <button className="btn btn-brass btn-sm" onClick={() => settleUp(s.from, s.to, s.amount)}>Record payment</button>}
                </div>
              ))
            ) : (
              <div className="mt-1 text-lg font-semibold">You’re all square.</div>
            )}
          </div>
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Share of the pool each month" sub={`The line is ${members[0]?.name}’s agreed ${members[0]?.share}%. Where the first colour stops is what they actually paid.`}>
          <Legend items={members.map((m) => ({ label: m.name, color: seriesVar(m.slot) }))} />
          <div className="mt-3 h-60">
            <ResponsiveContainer>
              <BarChart key={month} data={pctHistory} barCategoryGap="28%">
                <CartesianGrid vertical={false} strokeDasharray="2 4" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} width={44} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} allowDataOverflow tickFormatter={(v) => `${v}%`} />
                <Tooltip content={<ChartTip fmt={(v) => `${v.toFixed(0)}%`} />} />
                {members.map((m, i) => (
                  <RBar isAnimationActive={false} key={m.id} dataKey={m.name} stackId="p" fill={seriesVar(m.slot)} stroke="var(--surface)" strokeWidth={2} radius={i === members.length - 1 ? [4, 4, 0, 0] : 0} />
                ))}
                <ReferenceLine y={members[0]?.share} stroke="var(--ink)" strokeDasharray="4 3" strokeWidth={1.5} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Running balance" sub="Above zero: paid more than their share over these months. Below: owes the pool.">
          <Legend items={members.map((m) => ({ label: m.name, color: seriesVar(m.slot) }))} />
          <div className="mt-3 h-60">
            <ResponsiveContainer>
              <LineChart key={month} data={balanceHistory}>
                <CartesianGrid vertical={false} strokeDasharray="2 4" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v) => fmt(v, true)} />
                <ReferenceLine y={0} stroke="var(--ink-3)" />
                <Tooltip content={<ChartTip fmt={fmt} />} />
                {members.map((m) => (
                  <Line key={m.id} dataKey={m.name} stroke={seriesVar(m.slot)} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)', fill: seriesVar(m.slot) }} animationDuration={1000} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Shared costs by category" sub="Who paid for what in the shared pool this month" className="lg:col-span-2">
          <Legend items={members.map((m) => ({ label: m.name, color: seriesVar(m.slot) }))} />
          <div className="mt-3" style={{ height: Math.max(160, byCat.length * 40) }}>
            <ResponsiveContainer>
              <BarChart key={month} layout="vertical" data={byCat} barCategoryGap="25%">
                <CartesianGrid horizontal={false} strokeDasharray="2 4" />
                <XAxis type="number" tickLine={false} axisLine={false} tickFormatter={(v) => fmt(v, true)} />
                <YAxis type="category" dataKey="name" width={170} tickLine={false} axisLine={false} />
                <Tooltip content={<ChartTip fmt={fmt} />} />
                {members.map((m, i) => (
                  <RBar isAnimationActive={false} key={m.id} dataKey={m.name} stackId="c" fill={seriesVar(m.slot)} stroke="var(--surface)" strokeWidth={2} radius={i === members.length - 1 ? [0, 4, 4, 0] : 0} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>
    </>
  );
}
