import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, Link2, Plus, Trash2, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import clsx from 'clsx';
import { Avatar } from '../components/Avatar';
import { NewPinFields, pinOk } from '../components/PinPad';
import { listAccounts, parseInvite } from '../lib/api';
import { ROLES, roleName } from '../lib/auth';
import type { Role } from '../lib/types';
import { useStore, type NewPerson } from '../store/store';
import { CURRENCIES } from './Settings';

type Mode = 'start' | 'create' | 'join';
const STEPS = ['Your account', 'Your family', 'Add people', 'Sharing'];

export default function Onboarding() {
  const [mode, setMode] = useState<Mode>('start');
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.15fr]">
      <aside className="relative hidden overflow-hidden bg-pine p-12 text-on-pine lg:flex lg:flex-col dark:bg-surface dark:text-ink">
        <div className="flex items-center gap-3">
          <img src="./icon.svg" alt="" className="h-10 w-10 rounded-xl ring-1 ring-white/20" />
          <span className="display text-2xl font-bold">Hearth</span>
        </div>
        <FlowArt />
        <p className="mt-auto max-w-sm text-lg leading-relaxed opacity-80">
          One ledger for the whole family. Everyone signs in with their own PIN, sees the same numbers, and the shared costs are split the way you agree.
        </p>
      </aside>

      <main className="flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <img src="./icon.svg" alt="" className="h-10 w-10 rounded-xl" />
            <span className="display text-2xl font-bold">Hearth</span>
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={mode} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.25 }}>
              {mode === 'start' && <Start onPick={setMode} />}
              {mode === 'create' && <Create onBack={() => setMode('start')} />}
              {mode === 'join' && <Join onBack={() => setMode('start')} />}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}

function Start({ onPick }: { onPick: (m: Mode) => void }) {
  return (
    <>
      <h1 className="text-4xl font-bold leading-[1.05]">Welcome to Hearth</h1>
      <p className="mt-2 text-ink-2">Start a new family, or join the one someone already set up.</p>
      <div className="mt-8 grid gap-3">
        <button onClick={() => onPick('create')} className="panel group flex items-center gap-4 p-5 text-left transition-colors hover:border-pine">
          <span className="grid h-12 w-12 flex-none place-items-center rounded-2xl bg-pine text-on-pine"><Users size={22} /></span>
          <span className="flex-1">
            <span className="block text-lg font-semibold">Create a family</span>
            <span className="block text-sm text-ink-2">You’ll be the admin. Add your partner and others, and set how you share.</span>
          </span>
          <ArrowRight size={18} className="text-ink-3 transition-transform group-hover:translate-x-1" />
        </button>
        <button onClick={() => onPick('join')} className="panel group flex items-center gap-4 p-5 text-left transition-colors hover:border-pine">
          <span className="grid h-12 w-12 flex-none place-items-center rounded-2xl bg-brass-soft text-ink"><Link2 size={22} /></span>
          <span className="flex-1">
            <span className="block text-lg font-semibold">Join my family</span>
            <span className="block text-sm text-ink-2">Use the invite link your admin sent you.</span>
          </span>
          <ArrowRight size={18} className="text-ink-3 transition-transform group-hover:translate-x-1" />
        </button>
      </div>
    </>
  );
}

interface Draft extends NewPerson { key: string }

function Create({ onBack }: { onBack: () => void }) {
  const createFamily = useStore((s) => s.createFamily);
  const [step, setStep] = useState(0);
  const [me, setMe] = useState({ name: '', pin: '', confirm: '' });
  const [familyName, setFamilyName] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [people, setPeople] = useState<Draft[]>([]);
  const [adding, setAdding] = useState<{ name: string; role: Role; pin: string; confirm: string; canManage: boolean }>({ name: '', role: 'member', pin: '', confirm: '', canManage: true });
  const [split, setSplit] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  const everyone = [{ name: me.name || 'You', role: 'admin' as Role }, ...people];
  const payers = everyone.map((p, i) => ({ ...p, i })).filter((p) => p.role !== 'viewer');
  const evenSplit = () => {
    const s = everyone.map(() => 0);
    payers.forEach((p, j) => (s[p.i] = Math.floor(100 / payers.length) + (j === 0 ? 100 % payers.length : 0)));
    return s;
  };
  const shares = split.length === everyone.length ? split : evenSplit();
  const total = shares.reduce((a, b) => a + b, 0);

  const canNext = [me.name.trim() && pinOk(me), familyName.trim(), true, total === 100][step];
  const addPerson = () => {
    if (!adding.name.trim() || !pinOk(adding)) return;
    setPeople((p) => [...p, { key: crypto.randomUUID(), name: adding.name.trim(), role: adding.role, pin: adding.pin, canManage: adding.canManage }]);
    setAdding({ name: '', role: 'member', pin: '', confirm: '', canManage: true });
    setSplit([]);
  };
  const finish = async (demo: boolean) => {
    setBusy(true);
    await createFamily({ familyName, currency, admin: { name: me.name, pin: me.pin }, people, split: shares, demo });
  };
  const setShare = (i: number, v: number) => {
    const next = [...shares];
    next[i] = Math.max(0, Math.min(100, Math.round(v || 0)));
    if (payers.length === 2) {
      const other = payers.find((p) => p.i !== i)!.i;
      next[other] = 100 - next[i];
    }
    setSplit(next);
  };

  return (
    <>
      <button className="mb-4 inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink" onClick={step ? () => setStep(step - 1) : onBack}><ArrowLeft size={15} /> Back</button>
      <ol className="mb-6 flex gap-1.5" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1">
            <div className={clsx('h-1.5 rounded-full transition-colors', i <= step ? 'bg-pine' : 'bg-line')} />
            <div className={clsx('mt-1.5 hidden text-xs sm:block', i === step ? 'font-semibold text-ink' : 'text-ink-3')}>{s}</div>
          </li>
        ))}
      </ol>

      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.2 }}>
          {step === 0 && (
            <>
              <h1 className="text-3xl font-bold">Create your account</h1>
              <p className="mt-1 text-ink-2">You’ll be the family admin. You sign in with your name and a PIN.</p>
              <div className="mt-6 grid gap-4">
                <div><label className="label" htmlFor="me-name">Your name</label><input id="me-name" className="field" value={me.name} onChange={(e) => setMe({ ...me, name: e.target.value })} autoFocus /></div>
                <NewPinFields value={me} onChange={(v) => setMe({ ...me, ...v })} />
                <p className="text-xs text-ink-2">Pick something only you know. Don’t reuse your bank card PIN.</p>
              </div>
            </>
          )}
          {step === 1 && (
            <>
              <h1 className="text-3xl font-bold">Name your family</h1>
              <p className="mt-1 text-ink-2">This is what everyone sees when they sign in.</p>
              <div className="mt-6 grid gap-4">
                <div><label className="label" htmlFor="fam">Family name</label><input id="fam" className="field" placeholder="e.g. The Thomas family" value={familyName} onChange={(e) => setFamilyName(e.target.value)} autoFocus /></div>
                <div>
                  <label className="label" htmlFor="cur">Currency</label>
                  <select id="cur" className="field" value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
                </div>
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <h1 className="text-3xl font-bold">Add your family</h1>
              <p className="mt-1 text-ink-2">Give each person a starting PIN; they can change it after signing in. You can add more people later.</p>
              <ul className="mt-5 space-y-2">
                {everyone.map((p, i) => (
                  <li key={i} className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2">
                    <Avatar name={p.name} slot={i} size={32} />
                    <span className="flex-1 font-medium">{p.name}{i === 0 && <span className="text-ink-3"> (you)</span>}</span>
                    <span className="chip !bg-surface">{roleName(p.role)}</span>
                    {i > 0 && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { setPeople(people.filter((_, j) => j !== i - 1)); setSplit([]); }} aria-label={`Remove ${p.name}`}><Trash2 size={14} /></button>}
                  </li>
                ))}
              </ul>
              <div className="panel mt-4 grid gap-3 p-4">
                <div className="flex items-center gap-2 font-semibold"><UserPlus size={16} /> Add a person</div>
                <div className="grid grid-cols-[1fr_130px] gap-3">
                  <div><label className="label" htmlFor="p-name">Name</label><input id="p-name" className="field" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} /></div>
                  <div><label className="label" htmlFor="p-role">Role</label>
                    <select id="p-role" className="field" value={adding.role} onChange={(e) => setAdding({ ...adding, role: e.target.value as Role })}>{ROLES.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
                  </div>
                </div>
                <p className="-mt-1 text-xs text-ink-2">{ROLES.find((r) => r.id === adding.role)?.does}</p>
                <NewPinFields value={adding} onChange={(v) => setAdding({ ...adding, ...v })} />
                {adding.role === 'member' && (
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={adding.canManage} onChange={(e) => setAdding({ ...adding, canManage: e.target.checked })} className="h-4 w-4 accent-[var(--pine)]" /> Can change family settings and the split</label>
                )}
                <button className="btn btn-ghost" disabled={!adding.name.trim() || !pinOk(adding)} onClick={addPerson}><Plus size={16} /> Add {adding.name.trim() || 'person'}</button>
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <h1 className="text-3xl font-bold">How do you share?</h1>
              <p className="mt-1 text-ink-2">Each person’s part of shared costs and shared savings. Viewers don’t pay in. You can change this any time on the Fair share page.</p>
              <div className="mt-6 space-y-4">
                {payers.map((p) => (
                  <div key={p.i}>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="flex items-center gap-2 font-medium"><Avatar name={p.name} slot={p.i} size={24} />{p.name}</span>
                      <span className="flex items-center gap-1"><input type="number" min={0} max={100} className="field num !h-9 !w-20 text-right" value={shares[p.i]} onChange={(e) => setShare(p.i, Number(e.target.value))} aria-label={`${p.name} share`} />%</span>
                    </div>
                    <input type="range" min={0} max={100} value={shares[p.i]} onChange={(e) => setShare(p.i, Number(e.target.value))} className="w-full" style={{ accentColor: `var(--series-${(p.i % 8) + 1})` }} aria-label={`${p.name} share slider`} />
                  </div>
                ))}
                {total !== 100 && <p className="text-sm text-bad">The shares add up to {total}%. They need to make 100%.</p>}
              </div>
              <div className="mt-8 grid gap-2 sm:grid-cols-2">
                <button className="btn btn-primary !h-12" disabled={busy || total !== 100} onClick={() => void finish(false)}><Check size={16} /> Start with an empty ledger</button>
                <button className="btn btn-ghost !h-12" disabled={busy || total !== 100} onClick={() => void finish(true)}>Explore with sample data</button>
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>

      {step < 3 && (
        <button className="btn btn-primary mt-8 !h-12 w-full" disabled={!canNext} onClick={() => setStep(step + 1)}>
          {step === 2 ? (people.length ? 'Continue' : 'Skip for now') : 'Continue'} <ArrowRight size={16} />
        </button>
      )}
    </>
  );
}

function Join({ onBack }: { onBack: () => void }) {
  const joinFamily = useStore((s) => s.joinFamily);
  const [link, setLink] = useState('');
  const [manual, setManual] = useState(false);
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setError('');
    const c = manual ? { url: url.trim(), token: key.trim() } : parseInvite(link.trim());
    if (!c?.url || !c.token) return setError('That doesn’t look like a Hearth invite link. Ask your admin to copy it again from the Family page.');
    setBusy(true);
    try {
      const r = await listAccounts(c);
      if (!r.accounts.length) throw new Error('This sheet doesn’t have a family yet. The admin needs to connect it first.');
      joinFamily(c);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className="mb-4 inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink" onClick={onBack}><ArrowLeft size={15} /> Back</button>
      <h1 className="text-3xl font-bold">Join your family</h1>
      <p className="mt-1 text-ink-2">Opening the invite link on this device does this for you. Otherwise paste it here.</p>
      <div className="mt-6 grid gap-4">
        {!manual ? (
          <div><label className="label" htmlFor="inv">Invite link</label><textarea id="inv" rows={3} className="field !h-auto py-2 text-sm" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…github.io/hearth-finance/#/join?c=…" /></div>
        ) : (
          <>
            <div><label className="label" htmlFor="j-url">Web app URL</label><input id="j-url" className="field" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://script.google.com/macros/s/…/exec" /></div>
            <div><label className="label" htmlFor="j-key">Family key</label><input id="j-key" className="field" type="password" value={key} onChange={(e) => setKey(e.target.value)} /></div>
          </>
        )}
        <button className="text-left text-sm text-ink-2 underline underline-offset-2" onClick={() => setManual(!manual)}>{manual ? 'Paste an invite link instead' : 'I have a web app URL and family key instead'}</button>
        {error && <p className="rounded-xl bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}
        <button className="btn btn-primary !h-12" disabled={busy || (manual ? !url || !key : !link)} onClick={() => void go()}>{busy ? 'Checking…' : 'Find my family'}</button>
      </div>
    </>
  );
}

/** The welcome moment: streams of money joining into one household. */
function FlowArt() {
  const streams = [
    { y1: 60, h: 90, color: '#6aabf1' },
    { y1: 175, h: 70, color: '#f4935f' },
    { y1: 270, h: 40, color: '#33d1b0' },
  ];
  let y = 200 - 200 / 2;
  return (
    <svg viewBox="0 0 520 400" className="my-auto w-full" aria-hidden>
      <defs>
        <clipPath id="ob-reveal">
          <motion.rect x={0} y={0} height={400} initial={{ width: 0 }} animate={{ width: 520 }} transition={{ duration: 1.5, delay: 0.2, ease: [0.65, 0, 0.35, 1] }} />
        </clipPath>
      </defs>
      <g clipPath="url(#ob-reveal)">
        {streams.map((s, i) => {
          const y2 = y;
          y += s.h;
          return <path key={i} d={`M40,${s.y1} C220,${s.y1} 220,${y2} 380,${y2} L380,${y2 + s.h} C220,${y2 + s.h} 220,${s.y1 + s.h} 40,${s.y1 + s.h} Z`} fill={s.color} opacity={0.8} />;
        })}
        <rect x={380} y={100} width={14} height={200} rx={4} fill="var(--brass)" />
        <text x={406} y={200} dominantBaseline="middle" fill="currentColor" style={{ fontSize: 17, fontWeight: 700 }}>Shared pool</text>
      </g>
    </svg>
  );
}
