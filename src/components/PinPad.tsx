import { motion, useAnimationControls } from 'motion/react';
import { Check, Delete } from 'lucide-react';
import { useEffect, useState } from 'react';
import clsx from 'clsx';

/**
 * PIN entry: dots + keypad on touch screens, plain typing on laptops.
 * 4–6 digits; submits on ✓ / Enter (or automatically at 6).
 */
export function PinPad({ onSubmit, busy, error, attempt = 0, label = 'Enter your PIN', autoFocus = true }: { onSubmit: (pin: string) => void | Promise<void>; busy?: boolean; error?: string; attempt?: number; label?: string; autoFocus?: boolean }) {
  const [pin, setPin] = useState('');
  const shake = useAnimationControls();

  useEffect(() => {
    if (!error) return;
    setPin('');
    void shake.start({ x: [0, -10, 10, -8, 8, -4, 0], transition: { duration: 0.45 } });
  }, [error, attempt, shake]);

  const submit = (p = pin) => {
    if (p.length >= 4 && !busy) void onSubmit(p);
  };
  const press = (d: string) => {
    if (busy) return;
    setPin((p) => {
      const n = (p + d).slice(0, 6);
      if (n.length === 6 && p.length < 6) setTimeout(() => submit(n), 120);
      return n;
    });
  };

  useEffect(() => {
    if (!autoFocus) return;
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
      else if (e.key === 'Enter') submit();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  return (
    <div className="flex flex-col items-center">
      <div className="mb-1 text-sm font-medium text-ink-2">{label}</div>
      <motion.div animate={shake} className="flex h-10 items-center gap-3" aria-live="polite" aria-label={`${pin.length} digits entered`}>
        {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
          <motion.span
            key={i}
            className={clsx('h-3.5 w-3.5 rounded-full border-2', i < pin.length ? 'border-pine bg-pine' : 'border-line')}
            animate={{ scale: i === pin.length - 1 ? [1, 1.3, 1] : 1 }}
            transition={{ duration: 0.18 }}
          />
        ))}
      </motion.div>
      <div className="h-5 text-sm text-bad" role="alert">{error}</div>
      <div className="mt-2 grid grid-cols-3 gap-2.5">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <Key key={d} onClick={() => press(d)}>{d}</Key>
        ))}
        <Key onClick={() => setPin((p) => p.slice(0, -1))} aria-label="Delete digit" quiet><Delete size={20} /></Key>
        <Key onClick={() => press('0')}>0</Key>
        <Key onClick={() => submit()} aria-label="Confirm PIN" primary disabled={pin.length < 4 || busy}>
          {busy ? <motion.span className="h-5 w-5 rounded-full border-2 border-current border-t-transparent" animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }} /> : <Check size={22} />}
        </Key>
      </div>
    </div>
  );
}

function Key({ children, onClick, primary, quiet, disabled, ...rest }: { children: React.ReactNode; onClick: () => void; primary?: boolean; quiet?: boolean; disabled?: boolean; 'aria-label'?: string }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.9 }}
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        'num grid h-16 w-16 place-items-center rounded-full text-2xl font-semibold transition-colors disabled:opacity-35',
        primary ? 'bg-pine text-on-pine' : quiet ? 'text-ink-2 hover:bg-surface-2' : 'bg-surface-2 hover:bg-line',
      )}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

/** Two-step PIN choice used when creating accounts and changing PINs. */
export function NewPinFields({ value, onChange }: { value: { pin: string; confirm: string }; onChange: (v: { pin: string; confirm: string }) => void }) {
  const mismatch = value.confirm.length >= 4 && value.pin !== value.confirm;
  return (
    <div className="grid grid-cols-2 gap-3">
      <div>
        <label className="label" htmlFor="np1">PIN (4–6 digits)</label>
        <input id="np1" className="field num tracking-[0.4em]" type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={value.pin} onChange={(e) => onChange({ ...value, pin: e.target.value.replace(/\D/g, '') })} />
      </div>
      <div>
        <label className="label" htmlFor="np2">Repeat PIN</label>
        <input id="np2" className={clsx('field num tracking-[0.4em]', mismatch && '!border-bad')} type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={value.confirm} onChange={(e) => onChange({ ...value, confirm: e.target.value.replace(/\D/g, '') })} />
      </div>
      {mismatch && <p className="col-span-2 -mt-1 text-xs text-bad">The two PINs don’t match.</p>}
    </div>
  );
}

export const pinOk = (v: { pin: string; confirm: string }) => /^\d{4,6}$/.test(v.pin) && v.pin === v.confirm;
