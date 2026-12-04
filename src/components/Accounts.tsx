import { CreditCard, Landmark, Pencil, PiggyBank, Plus, Users, Wallet } from 'lucide-react';
import { useState } from 'react';
import { accountsOf } from '../lib/categorize';
import type { AccountKind, BankAccount } from '../lib/types';
import { uid } from '../lib/util';
import { usePerms, useStore } from '../store/store';
import { GoalSelect } from './TxnForm';
import { OwnerTag, Panel, Sheet } from './ui';

export const KIND: Record<AccountKind, { name: string; icon: typeof Wallet }> = {
  current: { name: 'Current account', icon: Landmark },
  savings: { name: 'Savings account', icon: PiggyBank },
  card: { name: 'Credit card', icon: CreditCard },
  cash: { name: 'Cash / wallet app', icon: Wallet },
};

export function AccountIcon({ a, size = 16 }: { a: BankAccount; size?: number }) {
  const I = a.owner === 'shared' ? Users : KIND[a.kind].icon;
  return <I size={size} />;
}

export function useAccounts() {
  const settings = useStore((s) => s.settings);
  const updateSettings = useStore((s) => s.updateSettings);
  const accounts = accountsOf(settings);
  const save = (a: BankAccount) => updateSettings({ accounts: accounts.some((x) => x.id === a.id) ? accounts.map((x) => (x.id === a.id ? a : x)) : [...accounts, a] });
  const remove = (id: string) => updateSettings({ accounts: accounts.filter((x) => x.id !== id) });
  return { accounts, save, remove };
}

export function AccountForm({ initial, onDone }: { initial?: Partial<BankAccount>; onDone: (a?: BankAccount) => void }) {
  const members = useStore((s) => s.settings.members).filter((m) => m.role !== 'viewer');
  const { me } = usePerms();
  const { save, remove, accounts } = useAccounts();
  const [a, setA] = useState<BankAccount>({ id: '', name: '', owner: me?.id ?? members[0]?.id ?? 'shared', kind: 'current', hints: '', ...initial } as BankAccount);
  const [error, setError] = useState('');
  const submit = () => {
    try {
      const out = { ...a, id: a.id || uid(), name: a.name.trim() };
      save(out);
      onDone(out);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (a.name.trim()) submit(); }}>
      <div><label className="label" htmlFor="ac-name">Name</label><input id="ac-name" className="field" placeholder="e.g. AIB current, Revolut, Joint account" value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} autoFocus /></div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="ac-owner">Whose account</label>
          <select id="ac-owner" className="field" value={a.owner} onChange={(e) => setA({ ...a, owner: e.target.value })}>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            <option value="shared">Joint (shared)</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ac-kind">Type</label>
          <select id="ac-kind" className="field" value={a.kind} onChange={(e) => setA({ ...a, kind: e.target.value as AccountKind })}>
            {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="ac-hints">How it appears on other statements</label>
        <input id="ac-hints" className="field" placeholder="e.g. revolut, 4821, fredy savings" value={a.hints} onChange={(e) => setA({ ...a, hints: e.target.value })} />
        <p className="mt-1 text-xs text-ink-2">Words or the last digits that show up when you move money to or from this account, separated by commas. Hearth uses them to recognise transfers so they aren’t counted as income or spending.</p>
      </div>
      {a.kind === 'savings' && (
        <div>
          <label className="label">Money moved in counts toward</label>
          <GoalSelect value={a.goalId} owner={a.owner} onChange={(v) => setA({ ...a, goalId: v })} />
        </div>
      )}
      {error && <p className="rounded-xl bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}
      <div className="flex justify-between gap-2">
        {a.id && accounts.length > 1 ? <button type="button" className="btn btn-ghost text-bad" onClick={() => { remove(a.id); onDone(); }}>Remove account</button> : <span />}
        <button className="btn btn-primary" disabled={!a.name.trim()}>{a.id ? 'Save account' : 'Add account'}</button>
      </div>
    </form>
  );
}

/** Family page panel: everyone's accounts. */
export function AccountsPanel() {
  const { accounts } = useAccounts();
  const { canManage } = usePerms();
  const members = useStore((s) => s.settings.members);
  const [edit, setEdit] = useState<Partial<BankAccount> | null>(null);
  const owners = [...members.map((m) => m.id), 'shared'].filter((o) => accounts.some((a) => a.owner === o));
  return (
    <Panel
      title="Bank accounts"
      sub="List every account and card, so money moved between them isn’t counted as income or spending."
      action={canManage && <button className="btn btn-ghost btn-sm" onClick={() => setEdit({})}><Plus size={14} /> Add</button>}
    >
      <div className="space-y-3">
        {owners.map((o) => (
          <div key={o}>
            <OwnerTag owner={o} className="mb-1 text-xs font-semibold text-ink-2" />
            <ul className="space-y-1">
              {accounts.filter((a) => a.owner === o).map((a) => (
                <li key={a.id} className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2">
                  <span className="text-ink-2"><AccountIcon a={a} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{a.name}</span>
                    <span className="block truncate text-xs text-ink-3">{KIND[a.kind].name}{a.hints ? ` · matches “${a.hints}”` : ' · add words to recognise transfers'}</span>
                  </span>
                  {canManage && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setEdit(a)} aria-label={`Edit ${a.name}`}><Pencil size={13} /></button>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit account' : 'Add an account'}>
        {edit && <AccountForm key={edit.id ?? 'new'} initial={edit} onDone={() => setEdit(null)} />}
      </Sheet>
    </Panel>
  );
}
