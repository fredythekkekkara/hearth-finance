import { motion } from 'motion/react';
import { PiggyBank, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHead, ReadOnlyNote } from '../components/Layout';
import { OwnerSelect } from '../components/TxnForm';
import { Amount, ChartTip, Empty, Legend, OwnerTag, Panel, Sheet, useMoney } from '../components/ui';
import { goalBalance, goalPace } from '../lib/finance';
import { seriesVar } from '../lib/palette';
import type { Goal } from '../lib/types';
import { lastMonths, monthLabel, shiftMonth, sum, thisMonth, uid } from '../lib/util';
import { usePerms, useStore } from '../store/store';

function Ring({ value, color, size = 88 }: { value: number; color: string; size?: number }) {
  const r = size / 2 - 7;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={8} />
      <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={8} strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - Math.min(1, value)) }} transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }} />
    </svg>
  );
}

export default function Savings() {
  const { goals, transactions, settings, upsertGoal, deleteGoal, addTxns } = useStore();
  const fmt = useMoney();
  const { members } = settings;
  const { canWrite } = usePerms();
  const [edit, setEdit] = useState<Goal | null>(null);
  const [give, setGive] = useState<Goal | null>(null);

  const groups = [{ id: 'shared', name: 'Shared goals', sub: 'Funded together, split by your agreement' }, ...members.map((m) => ({ id: m.id, name: `${m.name}’s savings`, sub: 'Only theirs, visible to both' }))];

  const months = lastMonths(thisMonth(), 12);
  const growth = useMemo(() => {
    return months.map((m) => {
      const row: Record<string, number | string> = { label: monthLabel(m) };
      for (const g of goals) {
        const upto = transactions.filter((t) => t.goalId === g.id && t.date.slice(0, 7) <= m);
        row[g.name] = goalBalance(g, upto);
      }
      return row;
    });
  }, [goals, transactions, months]);

  const sharedGoalIds = new Set(goals.filter((g) => g.owner === 'shared').map((g) => g.id));
  const sharedBy = members.map((m) => ({ m, v: sum(transactions.filter((t) => t.kind === 'saving' && t.goalId && sharedGoalIds.has(t.goalId) && t.paidBy === m.id), (t) => t.amount) }));
  const sharedTotal = sum(sharedBy, (x) => x.v);

  return (
    <>
      <PageHead title="Savings" sub="Your own pots and the ones you’re building together. Moving money into a goal is recorded as a saving, not as spending.">
        {canWrite && <button className="btn btn-primary" onClick={() => setEdit({ id: '', name: '', owner: 'shared', target: 0, startAmount: 0, emoji: '🎯' })}><Plus size={16} /> New goal</button>}
      </PageHead>
      <ReadOnlyNote />

      {!goals.length ? (
        <Panel><Empty icon={<PiggyBank size={22} />} title="No savings goals yet">Create a shared goal like a house deposit, or a personal one like an emergency fund.</Empty></Panel>
      ) : (
        <div className="grid gap-6">
          {groups.map((grp) => {
            const gs = goals.filter((g) => g.owner === grp.id);
            if (!gs.length) return null;
            return (
              <section key={grp.id}>
                <div className="mb-3 flex items-baseline justify-between">
                  <h2 className="text-xl font-semibold">{grp.name}</h2>
                  <span className="text-sm text-ink-2">{grp.sub}</span>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {gs.map((g, i) => {
                    const p = goalPace(g, transactions);
                    const ratio = g.target ? p.balance / g.target : 0;
                    const eta = p.monthsToGo === Infinity ? null : p.monthsToGo === 0 ? 'Reached' : monthLabel(shiftMonth(thisMonth(), p.monthsToGo), true);
                    const late = eta && g.deadline && p.monthsToGo > 0 && shiftMonth(thisMonth(), p.monthsToGo) > g.deadline;
                    return (
                      <div key={g.id} className="panel p-5">
                        <div className="flex items-start gap-4">
                          <div className="relative">
                            <Ring value={ratio} color={seriesVar(i + 2)} />
                            <span className="absolute inset-0 grid place-items-center text-2xl">{g.emoji}</span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <button className="truncate text-left text-lg font-semibold hover:underline" onClick={() => canWrite && setEdit(g)}>{g.name}</button>
                            <div><Amount value={p.balance} className="text-2xl font-semibold" /> <span className="text-sm text-ink-3">of {fmt(g.target)}</span></div>
                            <div className="text-xs text-ink-2">{Math.round(ratio * 100)}% there</div>
                          </div>
                        </div>
                        <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
                          <div className="well p-2.5"><div className="text-xs text-ink-2">Recent pace</div><div className="num font-semibold">{fmt(p.perMonth)}/mo</div></div>
                          <div className="well p-2.5"><div className="text-xs text-ink-2">On track for</div><div className={`font-semibold ${late ? 'text-warn' : ''}`}>{eta ?? 'Add money to see'}</div></div>
                        </div>
                        {g.deadline && <p className={`mt-2 text-xs ${late ? 'text-warn' : 'text-ink-2'}`}>{late ? `Behind the ${monthLabel(g.deadline, true)} target. ` : `Target: ${monthLabel(g.deadline, true)}. `}{p.remaining > 0 && g.deadline > thisMonth() ? `Needs ${fmt(p.remaining / Math.max(1, monthsBetween(thisMonth(), g.deadline)))}/mo.` : ''}</p>}
                        {canWrite && <button className="btn btn-ghost btn-sm mt-3 w-full" onClick={() => setGive(g)}><Plus size={14} /> Add money</button>}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
            <Panel title="Savings over the last year" sub="Balance of each goal at the end of each month">
              <Legend items={goals.map((g, i) => ({ label: g.name, color: seriesVar(i + 2) }))} />
              <div className="mt-3 h-64">
                <ResponsiveContainer>
                  <AreaChart data={growth}>
                    <CartesianGrid vertical={false} strokeDasharray="2 4" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} />
                    <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v) => fmt(v, true)} />
                    <Tooltip content={<ChartTip fmt={fmt} />} />
                    {goals.map((g, i) => (
                      <Area key={g.id} dataKey={g.name} stackId="s" stroke={seriesVar(i + 2)} fill={seriesVar(i + 2)} fillOpacity={0.25} strokeWidth={2} animationDuration={1100} />
                    ))}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title="Who funded the shared goals" sub={`All-time contributions, compared with your agreed split`}>
              <div className="space-y-4">
                {sharedBy.map(({ m, v }) => (
                  <div key={m.id}>
                    <div className="mb-1 flex justify-between text-sm"><span className="flex items-center gap-1.5"><span className="dot" style={{ background: seriesVar(m.slot) }} />{m.name}</span><span><span className="num font-semibold">{fmt(v)}</span> <span className="text-ink-3">{sharedTotal ? Math.round((v / sharedTotal) * 100) : 0}% · agreed {m.share}%</span></span></div>
                    <div className="relative h-3 rounded-full bg-surface-2">
                      <motion.div className="h-full rounded-full" style={{ background: seriesVar(m.slot) }} initial={{ width: 0 }} animate={{ width: `${sharedTotal ? (v / sharedTotal) * 100 : 0}%` }} transition={{ duration: 0.9 }} />
                      <div className="absolute -bottom-1 -top-1 w-[2px] bg-ink" style={{ left: `${m.share}%` }} title={`Agreed ${m.share}%`} />
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        </div>
      )}

      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit goal' : 'New goal'}>
        {edit && (
          <GoalForm
            g={edit}
            onSave={(g) => { upsertGoal({ ...g, id: g.id || uid() }); setEdit(null); }}
            onDelete={edit.id ? () => { deleteGoal(edit.id); setEdit(null); } : undefined}
          />
        )}
      </Sheet>
      <Sheet open={!!give} onClose={() => setGive(null)} title={`Add to ${give?.name ?? ''}`}>
        {give && (
          <Contribute
            goal={give}
            onSave={(amount, paidBy) => {
              addTxns([{ id: uid(), date: new Date().toISOString().slice(0, 10), description: `Saved to ${give.name}`, amount, kind: 'saving', categoryId: 'saving', paidBy, owner: give.owner, goalId: give.id, source: 'manual', createdAt: new Date().toISOString() }]);
              setGive(null);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

const monthsBetween = (a: string, b: string) => {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (yb - ya) * 12 + (mb - ma);
};

function GoalForm({ g, onSave, onDelete }: { g: Goal; onSave: (g: Goal) => void; onDelete?: () => void }) {
  const [x, setX] = useState(g);
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (x.name && x.target > 0) onSave(x); }}>
      <div className="grid grid-cols-[72px_1fr] gap-3">
        <div><label className="label">Icon</label><input className="field text-center text-xl" value={x.emoji} maxLength={4} onChange={(e) => setX({ ...x, emoji: e.target.value })} /></div>
        <div><label className="label">Name</label><input className="field" value={x.name} onChange={(e) => setX({ ...x, name: e.target.value })} placeholder="House deposit" autoFocus /></div>
      </div>
      <div><label className="label">Whose goal</label><OwnerSelect value={x.owner} onChange={(v) => setX({ ...x, owner: v })} /></div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Target</label><input className="field num" type="number" min={0} value={x.target || ''} onChange={(e) => setX({ ...x, target: Number(e.target.value) })} /></div>
        <div><label className="label">Already saved</label><input className="field num" type="number" min={0} value={x.startAmount || ''} onChange={(e) => setX({ ...x, startAmount: Number(e.target.value) })} /></div>
      </div>
      <div><label className="label">Target month (optional)</label><input className="field" type="month" value={x.deadline ?? ''} onChange={(e) => setX({ ...x, deadline: e.target.value || undefined })} /></div>
      <div className="mt-2 flex justify-between">
        {onDelete ? <button type="button" className="btn btn-ghost text-bad" onClick={onDelete}>Delete goal</button> : <span />}
        <button className="btn btn-primary" disabled={!x.name || !(x.target > 0)}>{g.id ? 'Save changes' : 'Create goal'}</button>
      </div>
    </form>
  );
}

function Contribute({ goal, onSave }: { goal: Goal; onSave: (amount: number, paidBy: string) => void }) {
  const members = useStore((s) => s.settings.members);
  const [amount, setAmount] = useState(0);
  const [paidBy, setPaidBy] = useState(goal.owner !== 'shared' ? goal.owner : members[0].id);
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (amount > 0) onSave(amount, paidBy); }}>
      <div><label className="label">Amount</label><input className="field num text-lg" type="number" min={0} step="0.01" autoFocus value={amount || ''} onChange={(e) => setAmount(Number(e.target.value))} /></div>
      {goal.owner === 'shared' && (
        <div><label className="label">From</label><select className="field" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
      )}
      <p className="text-xs text-ink-2">Recorded as a saving for <OwnerTag owner={goal.owner} />. If this transfer will also appear on a bank statement, leave that line out when you import it.</p>
      <button className="btn btn-primary" disabled={!(amount > 0)}>Add money</button>
    </form>
  );
}
