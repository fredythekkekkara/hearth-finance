import { AnimatePresence, motion } from 'motion/react';
import { Plus, ReceiptText, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Link } from 'react-router-dom';
import { LensSwitch, PageHead, ReadOnlyNote } from '../components/Layout';
import { TxnForm } from '../components/TxnForm';
import { Empty, OwnerTag, Panel, Seg, Sheet, useMoney } from '../components/ui';
import { inMonth, lensFilter } from '../lib/finance';
import { DIVISIONS, TRANSFER, TRANSFER_INFO, type Division, type Member, type Txn } from '../lib/types';
import { groupBy, sum } from '../lib/util';
import { usePerms, useStore } from '../store/store';

export default function Activity() {
  const { transactions, month, lens, settings } = useStore();
  const fmt = useMoney();
  const { canWrite } = usePerms();
  const [q, setQ] = useState('');
  const [div, setDiv] = useState<'all' | Division>('all');
  const [edit, setEdit] = useState<Txn | null>(null);
  const [adding, setAdding] = useState(false);
  const catBy = useMemo(() => new Map(settings.categories.map((c) => [c.id, c])), [settings.categories]);

  const list = useMemo(() => {
    const ql = q.toLowerCase();
    return inMonth(lensFilter(transactions, lens), month)
      .filter((t) => div === 'all' || catBy.get(t.categoryId)?.division === div)
      .filter((t) => !ql || t.description.toLowerCase().includes(ql) || catBy.get(t.categoryId)?.name.toLowerCase().includes(ql))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [transactions, lens, month, div, q, catBy]);
  const days = groupBy(list, (t) => t.date);
  const out = sum(list.filter((t) => t.kind !== 'income' && t.kind !== 'transfer'), (t) => t.amount);
  const inn = sum(list.filter((t) => t.kind === 'income'), (t) => t.amount);

  return (
    <>
      <PageHead title="Activity" sub="Every transaction this month. Tap one to recategorise it or change who it belongs to.">
        {canWrite && <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> Add</button>}
      </PageHead>
      <ReadOnlyNote />
      <div className="mb-4 flex flex-col gap-3">
        <LensSwitch />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input className="field pl-9" placeholder="Search description or category" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search transactions" />
          </div>
          <div className="scroll-x max-w-full">
            <Seg value={div} onChange={setDiv} options={[{ value: 'all', label: 'All' }, ...DIVISIONS.map((d) => ({ value: d.id, label: d.name }))]} />
          </div>
        </div>
        <div className="flex gap-4 text-sm text-ink-2">
          <span>{list.length} transactions</span>
          <span>In <b className="num text-ink">{fmt(inn)}</b></span>
          <span>Out <b className="num text-ink">{fmt(out)}</b></span>
        </div>
      </div>

      <Panel className="!p-0 overflow-hidden">
        {!list.length ? (
          <Empty icon={<ReceiptText size={22} />} title="Nothing here for this month" action={<Link className="btn btn-primary" to="/import">Import a statement</Link>}>
            Try another month, clear the filters, or import a statement.
          </Empty>
        ) : (
          Object.entries(days).map(([d, txs]) => (
            <div key={d}>
              <div className="sticky top-[57px] z-10 flex justify-between border-b border-line bg-surface-2/90 px-4 py-1.5 text-xs font-semibold text-ink-2 backdrop-blur">
                <span>{format(parseISO(d), 'EEEE d MMMM')}</span>
                <span className="num">{fmt(sum(txs.filter((t) => t.kind === 'expense'), (t) => t.amount))}</span>
              </div>
              <AnimatePresence initial={false}>
                {txs.map((t) => {
                  const c = catBy.get(t.categoryId);
                  const dv = DIVISIONS.find((x) => x.id === c?.division);
                  return (
                    <motion.button
                      layout
                      key={t.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0, height: 0 }}
                      onClick={() => canWrite && setEdit(t)}
                      className="flex w-full items-center gap-3 border-b border-line/60 px-4 py-3 text-left last:border-0 hover:bg-surface-2/60"
                    >
                      <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-surface-2 text-lg">{c?.emoji ?? TRANSFER_INFO[t.categoryId]?.emoji ?? '•'}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{t.description}</span>
                        <span className="flex flex-wrap items-center gap-x-2 text-xs text-ink-2">
                          <span>{c?.name ?? transferLabel(t, settings.members)}</span>
                          <span className="text-ink-3">{dv?.name}</span>
                          {t.kind !== 'transfer' && <OwnerTag owner={t.owner} />}
                          {t.owner === 'shared' && t.kind !== 'transfer' && <span className="text-ink-3">paid by {t.paidBy === 'shared' ? 'joint account' : settings.members.find((m) => m.id === t.paidBy)?.name}</span>}
                        </span>
                      </span>
                      <span className={`num whitespace-nowrap font-semibold ${t.kind === 'income' ? 'text-good' : t.kind === 'transfer' ? 'text-ink-3' : ''}`}>
                        {t.kind === 'income' ? '+' : t.kind === 'saving' ? '→ ' : t.kind === 'transfer' ? '⇄ ' : '−'}{fmt(t.amount)}
                      </span>
                    </motion.button>
                  );
                })}
              </AnimatePresence>
            </div>
          ))
        )}
      </Panel>

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a transaction">
        <TxnForm onDone={() => setAdding(false)} />
      </Sheet>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title="Edit transaction">
        {edit && <TxnForm key={edit.id} initial={edit} onDone={() => setEdit(null)} />}
      </Sheet>
    </>
  );
}

function transferLabel(t: Txn, members: Member[]) {
  const name = (id: string) => (id === 'shared' ? 'joint account' : members.find((m) => m.id === id)?.name ?? '?');
  if (t.categoryId === TRANSFER.family) return `${name(t.paidBy)} → ${name(t.owner)}`;
  if (t.categoryId === TRANSFER.pool) return `${name(t.paidBy)} → joint account`;
  if (t.categoryId === TRANSFER.own) return t.paidBy === 'shared' ? `joint account → ${name(t.owner)}` : 'Between own accounts';
  return '';
}
