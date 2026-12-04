import { motion } from 'motion/react';
import { ArrowRight, Check, Copy, KeyRound, LogOut, Pencil, ShieldCheck, Smartphone, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { AccountsPanel } from '../components/Accounts';
import { PageHead } from '../components/Layout';
import { NewPinFields, pinOk } from '../components/PinPad';
import { Panel, Sheet } from '../components/ui';
import { inviteLink } from '../lib/api';
import { ROLES, roleName } from '../lib/auth';
import { seriesVar } from '../lib/palette';
import type { Member, Role } from '../lib/types';
import { usePerms, useStore } from '../store/store';
import { CURRENCIES } from './Settings';

export default function Family() {
  const { settings, connection, updateSettings, signOut } = useStore();
  const { me, isAdmin, canManage } = usePerms();
  const [edit, setEdit] = useState<Member | null>(null);
  const [adding, setAdding] = useState(false);
  const [myPin, setMyPin] = useState(false);
  const [copied, setCopied] = useState(false);
  const members = settings.members;
  if (!me) return null;

  return (
    <>
      <PageHead title={settings.householdName} sub="Everyone in the family, what they can do, and how you share." />

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <div className="grid content-start gap-4">
          <Panel>
            <div className="flex items-center gap-4">
              <Avatar name={me.name} slot={me.slot} size={60} ring />
              <div className="min-w-0 flex-1">
                <div className="text-xl font-semibold">{me.name}</div>
                <div className="flex items-center gap-1.5 text-sm text-ink-2"><ShieldCheck size={14} /> {roleName(me.role)}{me.role === 'member' && (me.canManage !== false ? ' · can change family settings' : ' · money only')}</div>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn btn-ghost btn-sm" onClick={() => setEdit(me)}><Pencil size={14} /> Edit my name</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setMyPin(true)}><KeyRound size={14} /> Change my PIN</button>
              <button className="btn btn-ghost btn-sm ml-auto" onClick={signOut}><LogOut size={14} /> Sign out</button>
            </div>
          </Panel>

          <Panel title="Family settings" sub={canManage ? 'Anyone allowed to manage the family can change these.' : 'Ask an admin if you need to change these.'}>
            <div className="grid gap-3">
              <div><label className="label" htmlFor="fam-name">Family name</label><input id="fam-name" className="field" defaultValue={settings.householdName} disabled={!canManage} onBlur={(e) => e.target.value.trim() && e.target.value !== settings.householdName && updateSettings({ householdName: e.target.value.trim() })} /></div>
              <div><label className="label" htmlFor="fam-cur">Currency</label><select id="fam-cur" className="field" value={settings.currency} disabled={!canManage} onChange={(e) => updateSettings({ currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></div>
              <div>
                <span className="label">Shared pool split</span>
                <div className="flex h-3 overflow-hidden rounded-full">
                  {members.filter((m) => m.share > 0).map((m) => <motion.div key={m.id} className="h-full border-r-2 border-surface last:border-0" style={{ background: seriesVar(m.slot) }} initial={{ width: 0 }} animate={{ width: `${m.share}%` }} />)}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-ink-2">{members.filter((m) => m.share > 0).map((m) => <span key={m.id}>{m.name} {m.share}%</span>)}</div>
                <Link to="/share" className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-pine">{canManage ? 'Change the split' : 'See fair share'} <ArrowRight size={14} /></Link>
              </div>
            </div>
          </Panel>

          <Panel title="Family on other devices" sub={connection ? 'Send the invite link to a family member. They open it on their phone or laptop and sign in with their PIN.' : 'Right now this family lives on this device only. To use it on other phones and laptops, an admin connects a Google Sheet in Settings.'}>
            {connection ? (
              isAdmin ? (
                <>
                  <button className="btn btn-primary" onClick={() => { void navigator.clipboard.writeText(inviteLink(connection)); setCopied(true); setTimeout(() => setCopied(false), 1800); }}>
                    {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Invite link copied' : 'Copy invite link'}
                  </button>
                  <p className="mt-2 text-xs text-ink-2">The link gets a device into the family; each person still needs their own PIN. Share it privately.</p>
                </>
              ) : <p className="text-sm text-ink-2">Ask an admin for the invite link.</p>
            ) : (
              isAdmin && <Link to="/settings" className="btn btn-ghost"><Smartphone size={16} /> Connect a Google Sheet</Link>
            )}
          </Panel>
        </div>

        <div className="grid content-start gap-4">
          <Panel title="People" sub={`${members.length} ${members.length === 1 ? 'person' : 'people'}`} action={isAdmin && <button className="btn btn-primary btn-sm" onClick={() => setAdding(true)}><UserPlus size={14} /> Add person</button>}>
            <ul className="divide-y divide-line/70">
              {members.map((m, i) => (
                <motion.li key={m.id} className="flex items-center gap-3 py-3" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                  <Avatar name={m.name} slot={m.slot} size={42} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{m.name}{m.id === me.id && <span className="font-normal text-ink-3"> (you)</span>}</div>
                    <div className="text-xs text-ink-2">
                      {m.role === 'admin' ? 'Full control' : m.role === 'viewer' ? 'Read-only' : m.canManage !== false ? 'Money + family settings' : 'Money only'}
                      {m.share > 0 && ` · pays ${m.share}% of shared`}
                    </div>
                  </div>
                  <span className={`chip ${m.role === 'admin' ? '!bg-pine !text-on-pine' : ''}`}>{roleName(m.role)}</span>
                  {isAdmin && m.id !== me.id && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setEdit(m)} aria-label={`Edit ${m.name}`}><Pencil size={14} /></button>}
                </motion.li>
              ))}
            </ul>
          </Panel>

          <AccountsPanel />

          <Panel title="Who can do what">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-ink-2">
                  <tr><th className="py-2 pr-2 font-medium">Can…</th>{ROLES.map((r) => <th key={r.id} className="px-2 py-2 text-center font-medium">{r.name}</th>)}</tr>
                </thead>
                <tbody>
                  {[
                    ['See all spending, budgets and goals', true, true, true],
                    ['Import statements, add and edit money', true, true, false],
                    ['Change family settings and the split', true, 'If allowed', false],
                    ['Add people, change roles, reset PINs', true, false, false],
                    ['Connect the Google Sheet, invite devices', true, false, false],
                  ].map(([what, ...cells]) => (
                    <tr key={what as string} className="border-t border-line/70">
                      <td className="py-2 pr-2">{what}</td>
                      {cells.map((c, i) => <td key={i} className="px-2 py-2 text-center">{c === true ? <Check size={16} className="mx-auto text-good" aria-label="Yes" /> : c === false ? <span className="text-ink-3" aria-label="No">—</span> : <span className="text-xs text-ink-2">{c}</span>}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      </div>

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a person">
        <PersonForm onDone={() => setAdding(false)} />
      </Sheet>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id === me.id ? 'Edit my name' : `Edit ${edit?.name ?? ''}`}>
        {edit && <PersonForm key={edit.id} person={edit} self={edit.id === me.id} onDone={() => setEdit(null)} />}
      </Sheet>
      <Sheet open={myPin} onClose={() => setMyPin(false)} title="Change my PIN">
        <PinForm id={me.id} onDone={() => setMyPin(false)} />
      </Sheet>
    </>
  );
}

function PersonForm({ person, self, onDone }: { person?: Member; self?: boolean; onDone: () => void }) {
  const { addMember, updateMember, removeMember } = useStore();
  const [name, setName] = useState(person?.name ?? '');
  const [role, setRole] = useState<Role>(person?.role ?? 'member');
  const [canManage, setCanManage] = useState(person?.canManage !== false);
  const [pin, setPin] = useState({ pin: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setError('');
    setBusy(true);
    try {
      if (!person) await addMember({ name, role, pin: pin.pin, canManage });
      else updateMember(person.id, self ? { name: name.trim() } : { name: name.trim(), role, canManage });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div><label className="label" htmlFor="pf-name">Name</label><input id="pf-name" className="field" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></div>
      {!self && (
        <>
          <div>
            <span className="label">Role</span>
            <div className="grid gap-2">
              {ROLES.map((r) => (
                <label key={r.id} className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${role === r.id ? 'border-pine bg-surface-2' : 'border-line'}`}>
                  <input type="radio" name="role" className="mt-1 accent-[var(--pine)]" checked={role === r.id} onChange={() => setRole(r.id)} />
                  <span><span className="block font-semibold">{r.name}</span><span className="block text-xs text-ink-2">{r.does}</span></span>
                </label>
              ))}
            </div>
          </div>
          {role === 'member' && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--pine)]" checked={canManage} onChange={(e) => setCanManage(e.target.checked)} /> Can change family settings and the split</label>
          )}
          {!person && <NewPinFields value={pin} onChange={setPin} />}
          {!person && <p className="-mt-2 text-xs text-ink-2">Tell them this starting PIN; they can change it after they sign in.</p>}
        </>
      )}
      {error && <p className="rounded-xl bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}
      <div className="flex flex-wrap justify-between gap-2">
        {person && !self ? (
          <button type="button" className="btn btn-ghost text-bad" onClick={() => { try { if (confirm(`Remove ${person.name} from the family?`)) { removeMember(person.id); onDone(); } } catch (e) { setError((e as Error).message); } }}>Remove from family</button>
        ) : <span />}
        <button className="btn btn-primary" disabled={busy || !name.trim() || (!person && !pinOk(pin))}>{person ? 'Save changes' : 'Add to family'}</button>
      </div>
      {person && !self && (
        <details className="rounded-xl border border-line p-3">
          <summary className="cursor-pointer text-sm font-semibold">Reset {person.name}’s PIN</summary>
          <div className="mt-3"><PinForm id={person.id} onDone={onDone} /></div>
        </details>
      )}
    </form>
  );
}

function PinForm({ id, onDone }: { id: string; onDone: () => void }) {
  const setPin = useStore((s) => s.setPin);
  const [v, setV] = useState({ pin: '', confirm: '' });
  const [error, setError] = useState('');
  return (
    <div className="grid gap-3">
      <NewPinFields value={v} onChange={setV} />
      {error && <p className="text-sm text-bad">{error}</p>}
      <button type="button" className="btn btn-primary" disabled={!pinOk(v)} onClick={async () => { try { await setPin(id, v.pin); onDone(); } catch (e) { setError((e as Error).message); } }}>Save new PIN</button>
    </div>
  );
}
