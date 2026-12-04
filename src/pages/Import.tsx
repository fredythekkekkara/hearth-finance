import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Check, CheckCheck, FileSpreadsheet, Keyboard, List, RotateCcw, Sparkles, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { PageHead } from '../components/Layout';
import { CategorySelect, GoalSelect, OwnerSelect } from '../components/TxnForm';
import { Panel, Seg, useMoney } from '../components/ui';
import { isDuplicate, kindFor, suggest } from '../lib/categorize';
import { applyMapping, guessMapping, readFile, type Grid, type Mapping } from '../lib/statement';
import type { Kind, Owner, Rule, Txn } from '../lib/types';
import { merchantKey, uid } from '../lib/util';
import { seriesVar } from '../lib/palette';
import { usePerms, useStore } from '../store/store';
import { Empty } from '../components/ui';

interface Row {
  key: string;
  date: string;
  description: string;
  signed: number;
  categoryId: string;
  kind: Kind;
  owner: Owner;
  goalId?: string;
  include: boolean;
  reviewed: boolean;
  dup: boolean;
  confidence: 'rule' | 'keyword' | 'guess';
  changed: boolean;
}

const STEPS = ['Upload', 'Check columns', 'Review lines', 'Save'];

export default function Import() {
  const { settings, rules, transactions, addTxns, addRules, goals } = useStore();
  const fmt = useMoney();
  const nav = useNavigate();
  const { canWrite } = usePerms();
  const [step, setStep] = useState(0);
  const [paidBy, setPaidBy] = useState(settings.members[0]?.id ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [grid, setGrid] = useState<Grid>([]);
  const [map, setMap] = useState<Mapping | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'cards' | 'list'>('cards');
  const [cursor, setCursor] = useState(0);
  const [saved, setSaved] = useState<number | null>(null);
  const catBy = useMemo(() => new Map(settings.categories.map((c) => [c.id, c])), [settings.categories]);

  const onFile = async (f: File) => {
    setError('');
    setBusy(true);
    try {
      const g = await readFile(f);
      if (g.length < 2) throw new Error('No transactions found in this file. Is it a statement export?');
      setFile(f);
      setGrid(g);
      setMap(guessMapping(g));
      setStep(1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const parsed = useMemo(() => (map ? applyMapping(grid, map) : []), [grid, map]);

  const buildRows = () => {
    const batch = uid();
    const r: Row[] = parsed.map((p, i) => {
      const s = suggest(p.description, p.signed, rules, settings.categories, paidBy);
      const dup = isDuplicate({ date: p.date, amount: Math.abs(p.signed), description: p.description }, transactions);
      const goal = s.kind === 'saving' ? goals.find((g) => g.owner === s.owner)?.id : undefined;
      return { key: batch + i, ...p, ...s, goalId: goal, include: !dup, reviewed: dup, dup, changed: false };
    });
    setRows(r);
    setCursor(Math.max(0, r.findIndex((x) => !x.reviewed)));
    setStep(2);
  };

  const patch = useCallback((key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r))), []);
  const setCat = (r: Row, id: string) => {
    const c = catBy.get(id)!;
    const kind = kindFor(c, r.signed);
    patch(r.key, {
      categoryId: id,
      kind,
      owner: c.division === 'home' || c.division === 'auto' ? 'shared' : c.division === 'income' ? paidBy : r.owner,
      goalId: kind === 'saving' ? r.goalId : undefined,
      changed: true,
    });
  };

  const reviewedCount = rows.filter((r) => r.reviewed).length;
  const pending = rows.length - reviewedCount;
  const included = rows.filter((r) => r.include);

  // Keyboard review: Enter keeps, X skips, ← goes back
  const advance = useCallback(
    (from: number) => {
      const next = rows.findIndex((r, i) => i > from && !r.reviewed);
      setCursor(next >= 0 ? next : Math.min(from + 1, rows.length - 1));
    },
    [rows],
  );
  const decide = useCallback(
    (include: boolean) => {
      const r = rows[cursor];
      if (!r) return;
      patch(r.key, { include, reviewed: true });
      advance(cursor);
    },
    [rows, cursor, patch, advance],
  );
  useEffect(() => {
    if (step !== 2 || view !== 'cards') return;
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'SELECT' || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'Enter') { e.preventDefault(); decide(true); }
      else if (e.key.toLowerCase() === 'x') decide(false);
      else if (e.key === 'ArrowLeft') setCursor((c) => Math.max(0, c - 1));
      else if (e.key === 'ArrowRight') setCursor((c) => Math.min(rows.length - 1, c + 1));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [step, view, decide, rows.length]);

  const save = () => {
    const batch = uid();
    const now = new Date().toISOString();
    const txns: Txn[] = included.map((r) => ({
      id: uid(), date: r.date, description: r.description, amount: Math.abs(r.signed), kind: r.kind, categoryId: r.categoryId,
      paidBy, owner: r.owner, goalId: r.goalId, source: 'import', batch, createdAt: now,
    }));
    // Remember every confirmed merchant → category, so next month is mostly pre-filled.
    const learned = new Map<string, Rule>();
    for (const r of included) {
      if (r.confidence === 'rule' && !r.changed) continue;
      const match = merchantKey(r.description);
      if (match.length < 3) continue;
      learned.set(match, { id: uid(), match, categoryId: r.categoryId, owner: r.owner === paidBy ? undefined : r.owner, kind: r.kind });
    }
    addTxns(txns);
    if (learned.size) addRules([...learned.values()]);
    setSaved(txns.length);
    setStep(3);
  };

  const reset = () => { setStep(0); setFile(null); setGrid([]); setRows([]); setSaved(null); setMap(null); };
  const member = settings.members.find((m) => m.id === paidBy);

  if (!canWrite)
    return (
      <>
        <PageHead title="Import a statement" />
        <Panel><Empty icon={<Upload size={22} />} title="Viewers can’t import statements">Ask an admin or member to import, or ask an admin to change your role on the Family page.</Empty></Panel>
      </>
    );

  return (
    <>
      <PageHead title="Import a statement" sub="Upload a month of bank statement. Every line gets a suggested category; you confirm or change each one before anything is saved." />

      <ol className="mb-5 flex gap-2 overflow-x-auto text-sm" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className={clsx('flex items-center gap-2 whitespace-nowrap rounded-full py-1 pl-1 pr-3', i === step ? 'bg-pine text-on-pine' : i < step ? 'bg-surface-2 text-ink' : 'text-ink-3')}>
            <span className={clsx('grid h-6 w-6 place-items-center rounded-full text-xs font-bold', i === step ? 'bg-brass text-[#1b1407]' : 'bg-surface')}>{i < step ? <Check size={13} /> : i + 1}</span>
            {s}
          </li>
        ))}
      </ol>

      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.22 }}>
          {step === 0 && (
            <Panel>
              <div className="mb-5">
                <span className="label">Whose account is this statement from?</span>
                <div className="flex flex-wrap gap-2">
                  {settings.members.map((m) => (
                    <button key={m.id} onClick={() => setPaidBy(m.id)} className={clsx('chip !h-10 !px-4 text-[14px]', paidBy === m.id && '!bg-pine !text-on-pine')}>
                      <span className="dot" style={{ background: seriesVar(m.slot) }} /> {m.name}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-ink-2">This sets “paid by” on every line, which is what fair share uses to see who put in what.</p>
              </div>
              <DropZone busy={busy} onFile={onFile} />
              {error && <p className="mt-3 rounded-xl bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}
              <p className="mt-4 text-xs text-ink-2">
                CSV and Excel exports work best: most banks offer them under “Download statement” or “Export transactions”. PDF works for text-based statements; scanned PDFs can’t be read. Files are read on this device only.
              </p>
            </Panel>
          )}

          {step === 1 && map && (
            <Panel title="Check the columns" sub={`${file?.name} · we found ${parsed.length} transactions. Fix anything that looks wrong below.`}>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {(['date', 'description', 'amount', 'debit', 'credit'] as const).map((k) => (
                  <div key={k}>
                    <label className="label capitalize">{k === 'debit' ? 'Money out' : k === 'credit' ? 'Money in' : k}</label>
                    <select className="field" value={map[k]} onChange={(e) => setMap({ ...map, [k]: Number(e.target.value), ...(k === 'amount' && Number(e.target.value) >= 0 ? { debit: -1, credit: -1 } : {}), ...((k === 'debit' || k === 'credit') && Number(e.target.value) >= 0 ? { amount: -1 } : {}) })}>
                      <option value={-1}>—</option>
                      {(grid[map.header] ?? []).map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                    </select>
                  </div>
                ))}
                <div>
                  <label className="label">Date format</label>
                  <select className="field" value={map.dateOrder} onChange={(e) => setMap({ ...map, dateOrder: e.target.value as Mapping['dateOrder'] })}>
                    <option value="DMY">31/12/2026</option>
                    <option value="MDY">12/31/2026</option>
                    <option value="YMD">2026-12-31</option>
                  </select>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={map.invert} onChange={(e) => setMap({ ...map, invert: e.target.checked })} /> Spending is shown as positive numbers</label>
                <label className="flex items-center gap-2">Header row <input type="number" min={1} className="field !h-8 !w-16" value={map.header + 1} onChange={(e) => setMap({ ...map, header: Math.max(0, Number(e.target.value) - 1) })} /></label>
              </div>
              <div className="mt-4 overflow-x-auto rounded-xl border border-line">
                <table className="w-full text-sm">
                  <thead className="bg-surface-2 text-left text-xs text-ink-2"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Description</th><th className="px-3 py-2 text-right">Amount</th></tr></thead>
                  <tbody>
                    {parsed.slice(0, 8).map((p, i) => (
                      <tr key={i} className="border-t border-line">
                        <td className="whitespace-nowrap px-3 py-2">{p.date}</td>
                        <td className="max-w-[280px] truncate px-3 py-2">{p.description}</td>
                        <td className={clsx('num whitespace-nowrap px-3 py-2 text-right', p.signed > 0 && 'text-good')}>{p.signed > 0 ? '+' : '−'}{fmt(Math.abs(p.signed))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-5 flex justify-between">
                <button className="btn btn-ghost" onClick={reset}><ArrowLeft size={16} /> Choose another file</button>
                <button className="btn btn-primary" disabled={!parsed.length} onClick={buildRows}>Categorise {parsed.length} lines</button>
              </div>
            </Panel>
          )}

          {step === 2 && (
            <div className="grid gap-4">
              <div className="panel sticky top-[62px] z-20 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold">{reviewedCount} of {rows.length} checked</div>
                    <div className="text-xs text-ink-2">{included.length} will be saved · {rows.filter((r) => r.dup).length} look like duplicates · paid by {member?.name}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Seg value={view} onChange={setView} options={[{ value: 'cards', label: <span className="flex items-center gap-1"><Keyboard size={14} /> One by one</span> }, { value: 'list', label: <span className="flex items-center gap-1"><List size={14} /> List</span> }]} />
                    <button className="btn btn-primary" disabled={pending > 0 || !included.length} onClick={save} title={pending ? `Check the remaining ${pending} lines first` : undefined}>
                      <Check size={16} /> Save {included.length}
                    </button>
                  </div>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <motion.div className="h-full rounded-full bg-brass" animate={{ width: `${(reviewedCount / Math.max(1, rows.length)) * 100}%` }} />
                </div>
              </div>

              {view === 'cards' ? (
                <ReviewCard
                  row={rows[cursor]}
                  index={cursor}
                  total={rows.length}
                  fmt={fmt}
                  onCat={(id) => setCat(rows[cursor], id)}
                  onPatch={(p) => patch(rows[cursor].key, { ...p, changed: true })}
                  onKeep={() => decide(true)}
                  onSkip={() => decide(false)}
                  onBack={() => setCursor((c) => Math.max(0, c - 1))}
                  done={pending === 0}
                />
              ) : (
                <Panel className="!p-0 overflow-hidden" title={undefined}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3">
                    <span className="text-sm text-ink-2">Change anything that’s wrong, then tick each line. Lines with a <Sparkles size={12} className="inline" /> came from your own earlier choices.</span>
                    <button className="btn btn-ghost btn-sm" onClick={() => setRows((rs) => rs.map((r) => ({ ...r, reviewed: true })))}><CheckCheck size={14} /> Mark all as checked</button>
                  </div>
                  <ul>
                    {rows.map((r) => (
                      <li key={r.key} className={clsx('grid gap-2 border-b border-line/70 p-3 sm:grid-cols-[28px_1fr_200px_150px_110px] sm:items-center', !r.include && 'opacity-50')}>
                        <input type="checkbox" aria-label="Checked" className="h-5 w-5 accent-[var(--pine)]" checked={r.reviewed} onChange={(e) => patch(r.key, { reviewed: e.target.checked })} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 truncate font-medium">{r.confidence === 'rule' && <Sparkles size={13} className="flex-none text-brass" />}{r.description}</div>
                          <div className="text-xs text-ink-2">{format(parseISO(r.date), 'd MMM')} {r.dup && <span className="ml-1 rounded bg-brass-soft px-1.5 text-[11px] text-ink">possible duplicate</span>}</div>
                        </div>
                        <CategorySelect value={r.categoryId} onChange={(id) => setCat(r, id)} className="!h-9 text-sm" />
                        <OwnerSelect value={r.owner} onChange={(v) => patch(r.key, { owner: v, changed: true })} />
                        <div className="flex items-center justify-between gap-2 sm:justify-end">
                          <span className={clsx('num font-semibold', r.signed > 0 && 'text-good')}>{r.signed > 0 ? '+' : '−'}{fmt(Math.abs(r.signed))}</span>
                          <button className="btn btn-ghost btn-icon btn-sm" aria-label={r.include ? 'Leave out' : 'Include'} title={r.include ? 'Leave this line out' : 'Include this line'} onClick={() => patch(r.key, { include: !r.include, reviewed: true })}>
                            {r.include ? <X size={14} /> : <RotateCcw size={14} />}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
            </div>
          )}

          {step === 3 && (
            <Panel>
              <div className="flex flex-col items-center py-8 text-center">
                <motion.div initial={{ scale: 0.4, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', bounce: 0.5 }} className="mb-4 grid h-16 w-16 place-items-center rounded-full bg-good-soft text-good">
                  <Check size={30} strokeWidth={3} />
                </motion.div>
                <h2 className="text-2xl font-semibold">Saved {saved} transactions</h2>
                <p className="mt-1 max-w-sm text-sm text-ink-2">Your choices were remembered, so next month’s statement from the same shops will be categorised for you.</p>
                <div className="mt-5 flex gap-2">
                  <button className="btn btn-ghost" onClick={reset}>Import another</button>
                  <button className="btn btn-primary" onClick={() => nav('/')}>See the overview</button>
                </div>
              </div>
            </Panel>
          )}
        </motion.div>
      </AnimatePresence>
    </>
  );
}

function DropZone({ onFile, busy }: { onFile: (f: File) => void; busy: boolean }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <motion.div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
      onClick={() => input.current?.click()}
      animate={{ scale: over ? 1.01 : 1 }}
      className={clsx('flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors', over ? 'border-brass bg-brass-soft' : 'border-line hover:bg-surface-2/60')}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && input.current?.click()}
    >
      <div className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-pine text-on-pine">
        {busy ? <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}><Upload size={24} /></motion.div> : <FileSpreadsheet size={24} />}
      </div>
      <div className="font-semibold">{busy ? 'Reading your statement…' : 'Drop a statement here, or tap to choose'}</div>
      <div className="mt-1 text-sm text-ink-2">CSV, XLSX or PDF</div>
      <input ref={input} type="file" hidden accept=".csv,.txt,.xlsx,.xls,.pdf" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
    </motion.div>
  );
}

function ReviewCard({ row, index, total, fmt, onCat, onPatch, onKeep, onSkip, onBack, done }: {
  row?: Row; index: number; total: number; fmt: (v: number) => string; done: boolean;
  onCat: (id: string) => void; onPatch: (p: Partial<Row>) => void; onKeep: () => void; onSkip: () => void; onBack: () => void;
}) {
  if (!row) return null;
  const why = row.confidence === 'rule' ? 'Matched one of your earlier choices' : row.confidence === 'keyword' ? 'Guessed from the shop name' : 'No match — please pick a category';
  return (
    <div className="mx-auto w-full max-w-xl">
      {done && (
        <p className="mb-3 rounded-xl bg-good-soft px-3 py-2 text-center text-sm text-good">All lines checked. Press “Save” above, or keep browsing to change anything.</p>
      )}
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={row.key}
          className="panel p-5 sm:p-6"
          initial={{ opacity: 0, x: 60, rotate: 2 }}
          animate={{ opacity: 1, x: 0, rotate: 0 }}
          exit={{ opacity: 0, x: row.include ? -60 : 60, rotate: row.include ? -2 : 2 }}
          transition={{ type: 'spring', bounce: 0.2, duration: 0.4 }}
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.6}
          onDragEnd={(_, i) => { if (i.offset.x > 120) onKeep(); else if (i.offset.x < -120) onSkip(); }}
        >
          <div className="flex items-center justify-between text-xs text-ink-2">
            <span>Line {index + 1} of {total}</span>
            <span>{format(parseISO(row.date), 'EEE d MMM yyyy')}</span>
          </div>
          <div className="mt-3 text-lg font-semibold leading-snug">{row.description}</div>
          <div className={clsx('num mt-1 text-4xl font-semibold', row.signed > 0 && 'text-good')}>{row.signed > 0 ? '+' : '−'}{fmt(Math.abs(row.signed))}</div>
          {row.dup && <p className="mt-2 rounded-lg bg-brass-soft px-2.5 py-1.5 text-xs">This looks like a transaction you’ve already saved. It’s left out unless you keep it.</p>}
          <p className={clsx('mt-3 flex items-center gap-1.5 text-xs', row.confidence === 'guess' ? 'text-warn' : 'text-ink-2')}>
            <Sparkles size={13} /> {why}
          </p>
          <div className="mt-3 grid gap-3">
            <div>
              <span className="label">Category</span>
              <CategorySelect value={row.categoryId} onChange={onCat} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="label">Belongs to</span>
                <OwnerSelect value={row.owner} onChange={(v) => onPatch({ owner: v })} />
              </div>
              {row.kind === 'saving' ? (
                <div>
                  <span className="label">Savings goal</span>
                  <GoalSelect value={row.goalId} owner={row.owner} onChange={(v) => onPatch({ goalId: v })} />
                </div>
              ) : (
                <div>
                  <span className="label">Direction</span>
                  <button className="btn btn-ghost w-full" onClick={() => onPatch({ signed: -row.signed })}>{row.signed > 0 ? 'Money in' : 'Money out'} ⇄</button>
                </div>
              )}
            </div>
          </div>
          <div className="mt-5 grid grid-cols-[auto_1fr_1fr] gap-2">
            <button className="btn btn-ghost btn-icon" onClick={onBack} disabled={index === 0} aria-label="Previous line"><ArrowLeft size={16} /></button>
            <button className="btn btn-ghost" onClick={onSkip}><X size={16} /> Leave out</button>
            <button className="btn btn-primary" onClick={onKeep}><Check size={16} /> Looks right</button>
          </div>
          <p className="mt-3 hidden text-center text-xs text-ink-3 sm:block">Enter = looks right · X = leave out · ← → move</p>
          <p className="mt-3 text-center text-xs text-ink-3 sm:hidden">Swipe right to keep, left to leave out</p>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
