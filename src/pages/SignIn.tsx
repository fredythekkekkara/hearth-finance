import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, CloudOff, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { PinPad } from '../components/PinPad';
import { Avatar } from '../components/Avatar';
import { listAccounts } from '../lib/api';
import { roleName } from '../lib/auth';
import type { Member } from '../lib/types';
import { useStore } from '../store/store';

type Person = Pick<Member, 'id' | 'name' | 'role' | 'slot'>;

export default function SignIn() {
  const { settings, connection, signIn, lastAccountId, eraseDevice } = useStore();
  const [people, setPeople] = useState<Person[] | null>(connection ? null : settings.members);
  const [family, setFamily] = useState(settings.householdName);
  const [loadError, setLoadError] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!connection) return;
    listAccounts(connection)
      .then((r) => {
        setPeople(r.accounts);
        if (r.familyName) setFamily(r.familyName);
      })
      .catch((e) => {
        setLoadError((e as Error).message);
        if (settings.members.length) setPeople(settings.members); // offline: still show who's here
      });
  }, [connection, settings.members]);

  // Pre-select the last person (or the only one) once; after that, the back arrow really goes back.
  const autoPicked = useRef(false);
  useEffect(() => {
    if (!people || autoPicked.current) return;
    autoPicked.current = true;
    if (lastAccountId && people.some((p) => p.id === lastAccountId)) setPicked(lastAccountId);
    else if (people.length === 1) setPicked(people[0].id);
  }, [people, lastAccountId]);

  const person = people?.find((p) => p.id === picked);
  const hasPin = !connection ? !!settings.members.find((m) => m.id === picked)?.pinHash : true;

  const go = async (pin: string) => {
    setBusy(true);
    setError('');
    try {
      await signIn(picked!, pin);
    } catch (e) {
      setError((e as Error).message);
      setAttempt((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center pb-10">
      <div className="flex w-full flex-col items-center bg-pine px-5 pb-24 pt-[max(3rem,env(safe-area-inset-top))] text-center text-on-pine [border-radius:0_0_50%_50%/0_0_3rem_3rem] dark:bg-surface dark:text-ink">
        <img src="./icon.svg" alt="" className="mb-3 h-12 w-12 rounded-2xl ring-2 ring-white/20" />
        <h1 className="text-3xl font-bold">{family || 'Hearth'}</h1>
      </div>

      <div className="panel relative -mt-16 w-[calc(100%-2.5rem)] max-w-md p-6">
        <AnimatePresence mode="wait" initial={false}>
          {!person ? (
            <motion.div key="who" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
              <h2 className="mb-1 text-center text-xl font-semibold">Who’s using Hearth?</h2>
              <p className="mb-5 text-center text-sm text-ink-2">Choose yourself, then enter your PIN.</p>
              {!people ? (
                <div className="grid place-items-center py-8 text-ink-2"><Loader2 className="animate-spin" /></div>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  {people.map((p, i) => (
                    <motion.button
                      key={p.id}
                      onClick={() => { setPicked(p.id); setError(''); }}
                      className="flex flex-col items-center gap-2 rounded-2xl p-3 hover:bg-surface-2"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.05 }}
                    >
                      <Avatar name={p.name} slot={p.slot} size={56} />
                      <span className="max-w-full truncate text-sm font-semibold">{p.name}</span>
                      <span className="-mt-1.5 text-xs text-ink-3">{roleName(p.role)}</span>
                    </motion.button>
                  ))}
                </div>
              )}
              {loadError && <p className="mt-4 flex items-start gap-2 rounded-xl bg-bad-soft px-3 py-2 text-sm text-bad"><CloudOff size={16} className="mt-0.5 flex-none" />{loadError}</p>}
            </motion.div>
          ) : (
            <motion.div key="pin" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
              <div className="mb-4 flex items-center gap-3">
                {(people?.length ?? 0) > 1 && (
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { setPicked(null); setError(''); }} aria-label="Choose someone else"><ArrowLeft size={16} /></button>
                )}
                <Avatar name={person.name} slot={person.slot} size={44} />
                <div>
                  <div className="font-semibold">{person.name}</div>
                  <div className="text-xs text-ink-2">{roleName(person.role)}</div>
                </div>
              </div>
              <PinPad onSubmit={go} busy={busy} error={error} attempt={attempt} label={hasPin ? 'Enter your PIN' : 'Choose a PIN for this account'} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <button
        className={clsx('relative mt-6 text-xs text-ink-3 underline-offset-2 hover:underline')}
        onClick={() => confirm('Remove this family from this device? Data in your Google Sheet is not touched; without a sheet, everything on this device is deleted.') && eraseDevice()}
      >
        Not your family? Remove it from this device
      </button>
    </div>
  );
}
