import { motion } from 'motion/react';
import { useState } from 'react';
import { demoData } from '../lib/demo';
import { seriesVar } from '../lib/palette';
import { useStore } from '../store/store';
import { CURRENCIES } from './Settings';
import { shiftMonth, thisMonth } from '../lib/util';

export default function Onboarding() {
  const { settings, updateSettings, replaceAll, setMonth } = useStore();
  const [home, setHome] = useState('Our home');
  const [names, setNames] = useState(['', '']);
  const [currency, setCurrency] = useState(settings.currency);
  const [split, setSplit] = useState(50);

  const finish = (demo: boolean) => {
    const members = settings.members.map((m, i) => ({ ...m, name: names[i].trim() || m.name, share: i === 0 ? split : 100 - split }));
    updateSettings({ householdName: home || 'Our home', members, currency, onboarded: true });
    if (demo) {
      replaceAll({ ...demoData(members) });
      setMonth(shiftMonth(thisMonth(), -1)); // open on the last full month
    }
  };
  const ready = names.every((n) => n.trim());

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="relative hidden overflow-hidden bg-pine p-12 text-on-pine lg:flex lg:flex-col dark:bg-surface dark:text-ink">
        <div className="flex items-center gap-3">
          <img src="./icon.svg" alt="" className="h-10 w-10 rounded-xl ring-1 ring-white/20" />
          <span className="display text-2xl font-bold">Hearth</span>
        </div>
        <FlowArt names={names.map((n, i) => n || ['You', 'Your partner'][i])} split={split} />
        <p className="mt-auto max-w-sm text-lg leading-relaxed opacity-80">One ledger for the two of you. Home, car, your own spending and the goals you share, split the way you agree.</p>
      </div>

      <div className="flex items-center justify-center p-5 sm:p-10">
        <motion.div className="w-full max-w-md" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <img src="./icon.svg" alt="" className="h-10 w-10 rounded-xl" />
            <span className="display text-2xl font-bold">Hearth</span>
          </div>
          <h1 className="text-4xl font-bold leading-[1.05]">Set up your household</h1>
          <p className="mt-2 text-ink-2">Takes a minute. You can change all of this later in Settings.</p>

          <div className="mt-7 grid gap-4">
            <div><label className="label" htmlFor="ob-home">Household name</label><input id="ob-home" className="field" value={home} onChange={(e) => setHome(e.target.value)} /></div>
            <div className="grid grid-cols-2 gap-3">
              {[0, 1].map((i) => (
                <div key={i}>
                  <label className="label" htmlFor={`ob-n${i}`}><span className="dot mr-1.5 inline-block" style={{ background: seriesVar(i) }} />{i === 0 ? 'Your name' : 'Partner’s name'}</label>
                  <input id={`ob-n${i}`} className="field" value={names[i]} onChange={(e) => setNames(names.map((n, j) => (j === i ? e.target.value : n)))} />
                </div>
              ))}
            </div>
            <div>
              <label className="label" htmlFor="ob-cur">Currency</label>
              <select id="ob-cur" className="field" value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
            </div>
            <div>
              <span className="label">How do you split shared costs?</span>
              <div className="flex items-center gap-3">
                <span className="num w-12 text-right font-semibold">{split}%</span>
                <input type="range" min={0} max={100} step={5} value={split} onChange={(e) => setSplit(Number(e.target.value))} className="flex-1 accent-[var(--brass)]" aria-label="Split" />
                <span className="num w-12 font-semibold">{100 - split}%</span>
              </div>
              <p className="mt-1 text-xs text-ink-2">50/50 is a start. Later you can set it from your incomes instead.</p>
            </div>
          </div>

          <div className="mt-8 grid gap-2 sm:grid-cols-2">
            <button className="btn btn-primary !h-12" disabled={!ready} onClick={() => finish(false)}>Start with an empty ledger</button>
            <button className="btn btn-ghost !h-12" disabled={!ready} onClick={() => finish(true)}>Explore with sample data</button>
          </div>
          <p className="mt-4 text-center text-xs text-ink-2">Already set up on another device? Open the connect link your partner sent you.</p>
        </motion.div>
      </div>
    </div>
  );
}

/** The welcome moment: two streams of money joining into one household. */
function FlowArt({ names, split }: { names: string[]; split: number }) {
  const a = 40 + split * 1.2, b = 40 + (100 - split) * 1.2;
  const total = a + b;
  const y0 = 200 - total / 2;
  const streams = [
    { h: a, y1: 80, y2: y0, color: '#6aabf1', label: names[0], ly: 66, pct: split },
    { h: b, y1: 320 - b, y2: y0 + a, color: '#f4935f', label: names[1], ly: 346, pct: 100 - split },
  ];
  return (
    <svg viewBox="0 0 520 400" className="my-auto w-full" aria-hidden>
      <defs>
        <clipPath id="ob-reveal">
          <motion.rect x={0} y={0} height={400} initial={{ width: 0 }} animate={{ width: 520 }} transition={{ duration: 1.4, delay: 0.2, ease: [0.65, 0, 0.35, 1] }} />
        </clipPath>
      </defs>
      <g clipPath="url(#ob-reveal)">
        {streams.map((s, i) => (
          <path key={i} d={`M40,${s.y1} C220,${s.y1} 220,${s.y2} 380,${s.y2} L380,${s.y2 + s.h} C220,${s.y2 + s.h} 220,${s.y1 + s.h} 40,${s.y1 + s.h} Z`} fill={s.color} opacity={0.8} style={{ transition: 'd .4s' }} />
        ))}
        <rect x={380} y={y0} width={14} height={total} rx={4} fill="var(--brass)" />
        <text x={406} y={200} dominantBaseline="middle" fill="currentColor" style={{ fontSize: 17, fontWeight: 700 }}>Shared pool</text>
      </g>
      {streams.map((s, i) => (
        <text key={i} x={40} y={s.ly} fill="currentColor" style={{ fontSize: 15, fontWeight: 600 }}>{s.label} · {s.pct}%</text>
      ))}
    </svg>
  );
}
