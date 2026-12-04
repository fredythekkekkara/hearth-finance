import { useState } from 'react';
import { kindFor, ownerFor } from '../lib/categorize';
import { DIVISIONS, isTransferCat, TRANSFER_INFO, type Txn } from '../lib/types';
import { uid } from '../lib/util';
import { useStore } from '../store/store';

export function CategorySelect({ value, onChange, className }: { value: string; onChange: (id: string) => void; className?: string }) {
  const cats = useStore((s) => s.settings.categories);
  return (
    <select className={`field ${className ?? ''}`} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Category">
      {DIVISIONS.map((d) => (
        <optgroup key={d.id} label={d.name}>
          {cats.filter((c) => c.division === d.id).map((c) => (
            <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

export function OwnerSelect({ value, onChange, label = 'For' }: { value: string; onChange: (v: string) => void; label?: string }) {
  const members = useStore((s) => s.settings.members);
  return (
    <select className="field" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      <option value="shared">Shared pool</option>
      {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
    </select>
  );
}

export function GoalSelect({ value, onChange, owner }: { value?: string; onChange: (v?: string) => void; owner: string }) {
  const goals = useStore((s) => s.goals).filter((g) => g.owner === owner || owner === 'any');
  return (
    <select className="field" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} aria-label="Savings goal">
      <option value="">No goal</option>
      {goals.map((g) => <option key={g.id} value={g.id}>{g.emoji} {g.name}</option>)}
    </select>
  );
}

export function TxnForm({ initial, onDone }: { initial?: Txn; onDone: () => void }) {
  const { settings, addTxns, updateTxn, deleteTxns } = useStore();
  const me = settings.members[0]?.id ?? 'm1';
  const [t, setT] = useState<Txn>(
    initial ?? { id: uid(), date: new Date().toISOString().slice(0, 10), description: '', amount: 0, kind: 'expense', categoryId: 'groceries', paidBy: me, owner: 'shared', source: 'manual', createdAt: new Date().toISOString() },
  );
  const set = (p: Partial<Txn>) => setT((x) => ({ ...x, ...p }));
  const onCat = (id: string) => {
    const c = settings.categories.find((x) => x.id === id)!;
    set({ categoryId: id, kind: kindFor(c, t.kind === 'income' ? 1 : -1), owner: ownerFor(c, t.paidBy) });
  };
  const save = () => {
    if (!t.description.trim() || !(t.amount > 0)) return;
    (initial ? updateTxn : (x: Txn) => addTxns([x]))(t);
    onDone();
  };
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div>
        <label className="label" htmlFor="tf-desc">Description</label>
        <input id="tf-desc" className="field" value={t.description} onChange={(e) => set({ description: e.target.value })} placeholder="e.g. Weekly shop" autoFocus />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="tf-amt">Amount</label>
          <input id="tf-amt" className="field num" type="number" step="0.01" min="0" inputMode="decimal" value={t.amount || ''} onChange={(e) => set({ amount: Number(e.target.value) })} />
        </div>
        <div>
          <label className="label" htmlFor="tf-date">Date</label>
          <input id="tf-date" className="field" type="date" value={t.date} onChange={(e) => set({ date: e.target.value })} />
        </div>
      </div>
      {isTransferCat(t.categoryId) ? (
        <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm">
          <b>{TRANSFER_INFO[t.categoryId].emoji} {TRANSFER_INFO[t.categoryId].name}.</b> {TRANSFER_INFO[t.categoryId].effect}
        </p>
      ) : (
      <div>
        <label className="label">Category</label>
        <CategorySelect value={t.categoryId} onChange={onCat} />
      </div>
      )}
      {!isTransferCat(t.categoryId) && <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Paid by</label>
          <select className="field" value={t.paidBy} onChange={(e) => set({ paidBy: e.target.value })}>
            {settings.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            <option value="shared">Joint account</option>
          </select>
        </div>
        <div>
          <label className="label">Belongs to</label>
          <OwnerSelect value={t.owner} onChange={(v) => set({ owner: v })} />
        </div>
      </div>}
      {t.kind === 'saving' && (
        <div>
          <label className="label">Savings goal</label>
          <GoalSelect value={t.goalId} owner={t.owner} onChange={(v) => set({ goalId: v })} />
        </div>
      )}
      <div>
        <label className="label" htmlFor="tf-notes">Notes</label>
        <input id="tf-notes" className="field" value={t.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
      </div>
      <div className="mt-2 flex justify-between gap-2">
        {initial ? (
          <button type="button" className="btn btn-ghost text-bad" onClick={() => { deleteTxns([t.id]); onDone(); }}>Delete</button>
        ) : <span />}
        <button className="btn btn-primary" type="submit" disabled={!t.description.trim() || !(t.amount > 0)}>
          {initial ? 'Save changes' : 'Add transaction'}
        </button>
      </div>
    </form>
  );
}
