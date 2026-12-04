import { motion } from 'motion/react';
import { AlertTriangle, Check, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import clsx from 'clsx';
import { accountsOf } from '../lib/categorize';
import type { Txn } from '../lib/types';
import { monthLabel, sum } from '../lib/util';
import { usePerms, useStore } from '../store/store';
import { useMoney } from './ui';

type Scope = 'selected' | 'shown' | 'month' | 'import' | 'demo' | 'all';

interface Props {
  /** Ids ticked in select mode. */
  selected: string[];
  /** What the Activity list currently shows (month + person + filters). */
  shown: Txn[];
  onDone: (deleted: number) => void;
}

/** Bulk delete, always behind the signed-in person's PIN. */
export function BulkDelete({ selected, shown, onDone }: Props) {
  const { transactions, month, settings, bulkDelete } = useStore();
  const { isAdmin } = usePerms();
  const fmt = useMoney();
  const accounts = accountsOf(settings);

  const imports = useMemo(() => {
    const by = new Map<string, Txn[]>();
    for (const t of transactions) if (t.source === 'import' && t.batch) (by.get(t.batch) ?? by.set(t.batch, []).get(t.batch)!).push(t);
    return [...by.entries()]
      .map(([batch, txs]) => {
        const dates = txs.map((t) => t.date).sort();
        return {
          batch,
          txs,
          when: txs[0].createdAt,
          account: accounts.find((a) => a.id === txs[0].account)?.name ?? 'Statement',
          range: `${format(parseISO(dates[0]), 'd MMM')} – ${format(parseISO(dates[dates.length - 1]), 'd MMM yyyy')}`,
        };
      })
      .sort((a, b) => b.when.localeCompare(a.when));
  }, [transactions, accounts]);
  const demo = transactions.filter((t) => t.source === 'demo');

  const [scope, setScope] = useState<Scope>(selected.length ? 'selected' : 'month');
  const [batch, setBatch] = useState(imports[0]?.batch ?? '');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const target: Txn[] = (() => {
    switch (scope) {
      case 'selected': return transactions.filter((t) => selected.includes(t.id));
      case 'shown': return shown;
      case 'month': return transactions.filter((t) => t.date.startsWith(month));
      case 'import': return imports.find((i) => i.batch === batch)?.txs ?? [];
      case 'demo': return demo;
      case 'all': return transactions;
    }
  })();
  const out = sum(target.filter((t) => t.kind === 'expense' || t.kind === 'saving'), (t) => t.amount);
  const inn = sum(target.filter((t) => t.kind === 'income'), (t) => t.amount);

  const options: { id: Scope; label: string; hint: string; count: number; show: boolean }[] = [
    { id: 'selected', label: 'The ones I ticked', hint: 'Lines selected in the list', count: selected.length, show: selected.length > 0 },
    { id: 'shown', label: 'Everything shown in the list', hint: `${monthLabel(month, true)}, with the current filters`, count: shown.length, show: true },
    { id: 'month', label: `All of ${monthLabel(month, true)}`, hint: 'Every person, every account', count: transactions.filter((t) => t.date.startsWith(month)).length, show: true },
    { id: 'import', label: 'One statement import', hint: 'Undo an import, whatever months it covered', count: imports.find((i) => i.batch === batch)?.txs.length ?? 0, show: imports.length > 0 },
    { id: 'demo', label: 'Sample data', hint: 'The example transactions', count: demo.length, show: demo.length > 0 },
    { id: 'all', label: 'Everything', hint: 'All transactions, all months (admin only)', count: transactions.length, show: isAdmin },
  ];

  const go = async () => {
    setError('');
    setBusy(true);
    try {
      await bulkDelete(target.map((t) => t.id), pin);
      onDone(target.length);
    } catch (e) {
      setError((e as Error).message);
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4">
      <div className="grid gap-2" role="radiogroup" aria-label="What to delete">
        {options.filter((o) => o.show).map((o) => (
          <label key={o.id} className={clsx('flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors', scope === o.id ? 'border-bad bg-bad-soft' : 'border-line hover:bg-surface-2')}>
            <input type="radio" name="scope" className="mt-1 accent-[var(--status-bad)]" checked={scope === o.id} onChange={() => setScope(o.id)} />
            <span className="flex-1">
              <span className="flex justify-between gap-2 font-semibold"><span>{o.label}</span><span className="num text-sm text-ink-2">{o.count}</span></span>
              <span className="block text-xs text-ink-2">{o.hint}</span>
              {o.id === 'import' && scope === 'import' && (
                <select className="field mt-2 !h-9 text-sm" value={batch} onChange={(e) => setBatch(e.target.value)} aria-label="Which import">
                  {imports.map((i) => (
                    <option key={i.batch} value={i.batch}>{i.account} · {i.range} · {i.txs.length} lines · imported {format(parseISO(i.when), 'd MMM HH:mm')}</option>
                  ))}
                </select>
              )}
            </span>
          </label>
        ))}
      </div>

      <div className="well p-3 text-sm">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span><b className="num">{target.length}</b> transactions</span>
          <span>out <b className="num">{fmt(out)}</b></span>
          <span>in <b className="num">{fmt(inn)}</b></span>
        </div>
        {target.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-xs text-ink-2">
            {target.slice(0, 4).map((t) => <li key={t.id} className="truncate">{t.date} · {t.description} · {fmt(t.amount)}</li>)}
            {target.length > 4 && <li>…and {target.length - 4} more</li>}
          </ul>
        )}
      </div>

      <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); if (target.length && pin.length >= 4) void go(); }}>
        <label className="label !mb-0" htmlFor="bd-pin">Enter your PIN to delete</label>
        <input id="bd-pin" className="field num tracking-[0.4em]" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
        {error && <p className="flex items-center gap-1.5 text-sm text-bad"><AlertTriangle size={14} /> {error}</p>}
        <motion.button whileTap={{ scale: 0.97 }} className="btn btn-danger mt-1" disabled={!target.length || pin.length < 4 || busy}>
          {busy ? 'Checking PIN…' : <><Trash2 size={16} /> Delete {target.length} transaction{target.length === 1 ? '' : 's'}</>}
        </motion.button>
        <p className="text-xs text-ink-2">This can’t be undone. Budgets, goals and learned shops are kept; download a backup in Settings first if you might want these back.</p>
      </form>
    </div>
  );
}

export function DeletedToast({ n }: { n: number }) {
  return (
    <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} className="fixed inset-x-0 bottom-24 z-50 mx-auto flex w-fit items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-lg lg:bottom-8" role="status">
      <Check size={16} /> Deleted {n} transaction{n === 1 ? '' : 's'}
    </motion.div>
  );
}
