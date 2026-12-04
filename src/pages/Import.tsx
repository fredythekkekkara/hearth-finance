import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowLeftRight, Check, CheckCheck, FileSpreadsheet, Keyboard, Link2, List, Plus, RotateCcw, Sparkles, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { AccountForm, AccountIcon, KIND, useAccounts } from '../components/Accounts';
import { AiCategorise } from '../components/AiCategorise';
import type { Labelled } from '../lib/ai';
import { PageHead } from '../components/Layout';
import { CategorySelect, GoalSelect, OwnerSelect } from '../components/TxnForm';
import { Empty, OwnerTag, Panel, Seg, Sheet, useMoney } from '../components/ui';
import { classify, findCounterpart, isDuplicate, kindFor, transferLine, type Classified } from '../lib/categorize';
import { applyMapping, guessMapping, readFile, type Grid, type Mapping } from '../lib/statement';
import { TRANSFER, TRANSFER_INFO, type BankAccount, type Category, type Member, type Rule, type Txn } from '../lib/types';
import { merchantKey, uid } from '../lib/util';
import { usePerms, useStore } from '../store/store';

interface Row extends Classified {
  key: string;
  date: string;
  description: string;
  signed: number;
  include: boolean;
  reviewed: boolean;
  dup: boolean;
  /** Existing transaction this line is the other side of (from another statement). */
  counterpart?: Txn;
  changed: boolean;
}

type LineType = 'spend' | 'income' | 'saving' | 'transfer';
const typeOf = (r: Pick<Row, 'kind'>): LineType => (r.kind === 'expense' ? 'spend' : r.kind === 'income' ? 'income' : r.kind === 'saving' ? 'saving' : 'transfer');

const STEPS = ['Upload', 'Check columns', 'Review lines', 'Save'];

export default function Import() {
  const { settings, rules, transactions, addTxns, addRules, updateTxn, goals } = useStore();
  const fmt = useMoney();
  const nav = useNavigate();
  const { canWrite, canManage, me } = usePerms();
  const { accounts } = useAccounts();
  const [step, setStep] = useState(0);
  const [accountId, setAccountId] = useState(() => accounts.find((a) => a.owner === me?.id)?.id ?? accounts[0]?.id ?? '');
  const [addingAccount, setAddingAccount] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [grid, setGrid] = useState<Grid>([]);
  const [map, setMap] = useState<Mapping | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'cards' | 'list'>('cards');
  const [cursor, setCursor] = useState(0);
  const [saved, setSaved] = useState<{ n: number; transfers: number } | null>(null);
  const catBy = useMemo(() => new Map(settings.categories.map((c) => [c.id, c])), [settings.categories]);
  const account = accounts.find((a) => a.id === accountId);
  const stmtOwner = account?.owner ?? me?.id ?? '';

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
    if (!account) return;
    const batch = uid();
    const used = new Set<string>();
    const ctx = { account, accounts, members: settings.members, rules, categories: settings.categories };
    const r: Row[] = parsed.map((p, i) => {
      const c = classify(p.description, p.signed, ctx);
      const dup = isDuplicate({ date: p.date, amount: Math.abs(p.signed), description: p.description }, transactions);
      // The other side of a transfer saved from another statement → leave this one out (it would count twice).
      const counterpart = !dup && (c.kind === 'transfer' || c.kind === 'saving' || c.confidence === 'guess') ? findCounterpart(p.date, p.signed, account, transactions, used) : undefined;
      if (counterpart) used.add(counterpart.id);
      const goalId = c.kind === 'saving' ? c.goalId ?? goals.find((g) => g.owner === c.owner)?.id : undefined;
      const base = counterpart ? { ...c, kind: counterpart.kind, categoryId: counterpart.categoryId, paidBy: counterpart.paidBy, owner: counterpart.owner, goalId: counterpart.goalId } : { ...c, goalId };
      return { key: batch + i, ...p, ...base, include: !dup && !counterpart, reviewed: dup || !!counterpart, dup, counterpart, changed: false };
    });
    setRows(r);
    setCursor(Math.max(0, r.findIndex((x) => !x.reviewed)));
    setStep(2);
  };

  const patch = useCallback((key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p, changed: true } : r))), []);

  /** Apply Claude's labels: only type/category/owner change; amounts, dates and inclusion never do. */
  const applyAi = (updates: Map<number, Labelled>) =>
    setRows((rs) =>
      rs.map((r, i) => {
        const u = updates.get(i);
        if (!u || !r.include || r.dup || r.counterpart) return r;
        const same = u.categoryId === r.categoryId && u.kind === r.kind && u.owner === r.owner && u.paidBy === r.paidBy;
        const goalId = u.kind === 'saving' ? r.goalId ?? goals.find((g) => g.owner === u.owner)?.id : undefined;
        return { ...r, categoryId: u.categoryId, kind: u.kind, owner: u.owner, paidBy: u.paidBy, goalId, reason: u.note, confidence: 'ai', changed: true, reviewed: same ? r.reviewed : false };
      }),
    );
  const aiLines = rows.map((r, i) => ({ i, date: r.date, description: r.description, signed: r.signed, ok: r.include && !r.dup && !r.counterpart })).filter((l) => l.ok);

  const reviewedCount = rows.filter((r) => r.reviewed).length;
  const pending = rows.length - reviewedCount;
  const included = rows.filter((r) => r.include);

  // Keyboard review: Enter keeps, X skips, ← → move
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
      setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, include, reviewed: true } : x)));
      advance(cursor);
    },
    [rows, cursor, advance],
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
      paidBy: r.paidBy, owner: r.owner, goalId: r.goalId, source: 'import', batch, createdAt: now, account: accountId,
    }));
    // Mark the earlier side of each matched transfer so it isn't matched again.
    for (const r of rows) if (r.counterpart && !r.include) updateTxn({ ...r.counterpart, link: accountId });
    // Remember confirmed shops and payees, so next month is mostly pre-filled.
    const learned = new Map<string, Rule>();
    for (const r of included) {
      if ((r.confidence === 'rule' || r.confidence === 'transfer') && !r.changed) continue;
      const match = merchantKey(r.description);
      if (match.length < 3) continue;
      const otherParty = r.kind === 'transfer' ? (r.paidBy === stmtOwner ? r.owner : r.paidBy) : r.owner;
      learned.set(match, { id: uid(), match, categoryId: r.categoryId, owner: otherParty === stmtOwner ? undefined : otherParty, kind: r.kind });
    }
    addTxns(txns);
    if (learned.size) addRules([...learned.values()]);
    setSaved({ n: txns.length, transfers: txns.filter((t) => t.kind === 'transfer').length });
    setStep(3);
  };

  const reset = () => { setStep(0); setFile(null); setGrid([]); setRows([]); setSaved(null); setMap(null); };

  if (!canWrite)
    return (
      <>
        <PageHead title="Import a statement" />
        <Panel><Empty icon={<Upload size={22} />} title="Viewers can’t import statements">Ask an admin or member to import, or ask an admin to change your role on the Family page.</Empty></Panel>
      </>
    );

  const counts = {
    transfers: rows.filter((r) => r.include && r.kind === 'transfer').length,
    pairs: rows.filter((r) => r.counterpart).length,
  };

  return (
    <>
      <PageHead title="Import a statement" sub="Upload one account’s statement for a month. Every line gets a suggestion; transfers between accounts and family members are recognised so they aren’t counted as income or spending." />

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
                <span className="label">Which account is this statement from?</span>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {accounts.map((a) => (
                    <button key={a.id} onClick={() => setAccountId(a.id)} className={clsx('flex items-center gap-3 rounded-xl border p-3 text-left transition-colors', accountId === a.id ? 'border-pine bg-pine text-on-pine' : 'border-line hover:bg-surface-2')}>
                      <span className={clsx('grid h-9 w-9 flex-none place-items-center rounded-lg', accountId === a.id ? 'bg-white/15' : 'bg-surface-2 text-ink-2')}><AccountIcon a={a} /></span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{a.name}</span>
                        <span className={clsx('block truncate text-xs', accountId === a.id ? 'opacity-75' : 'text-ink-2')}>{KIND[a.kind].name} · <OwnerTag owner={a.owner} /></span>
                      </span>
                    </button>
                  ))}
                  {canManage && (
                    <button onClick={() => setAddingAccount(true)} className="flex items-center gap-3 rounded-xl border border-dashed border-line p-3 text-left text-sm font-semibold text-ink-2 hover:bg-surface-2">
                      <span className="grid h-9 w-9 place-items-center rounded-lg bg-surface-2"><Plus size={16} /></span> Add an account
                    </button>
                  )}
                </div>
                <p className="mt-2 text-xs text-ink-2">
                  Add each account and card you use (Family page → Bank accounts) with words that identify it on statements. Then money moved between them is recognised as a transfer, not income.
                </p>
              </div>
              <DropZone busy={busy} onFile={onFile} disabled={!account} />
              {error && <p className="mt-3 rounded-xl bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}
              <p className="mt-4 text-xs text-ink-2">
                CSV and Excel exports work best: most banks offer them under “Download statement” or “Export transactions”. PDF works for text-based statements; scanned PDFs can’t be read. Files are read on this device only.
              </p>
            </Panel>
          )}

          {step === 1 && map && (
            <Panel title="Check the columns" sub={`${file?.name} · ${account?.name} · we found ${parsed.length} transactions. Fix anything that looks wrong below.`}>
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

          {step === 2 && account && (
            <div className="grid gap-4">
              <div className="panel sticky top-[62px] z-20 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold">{reviewedCount} of {rows.length} checked</div>
                    <div className="text-xs text-ink-2">
                      {included.length} will be saved · {counts.transfers} transfers · {counts.pairs ? `${counts.pairs} already recorded from another statement · ` : ''}{rows.filter((r) => r.dup).length} duplicates · {account.name}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button className="btn btn-brass" onClick={() => setAiOpen(true)} disabled={!aiLines.length}><Sparkles size={16} /> Categorise with Claude</button>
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
                  account={account}
                  onPatch={(p) => patch(rows[cursor].key, p)}
                  onKeep={() => decide(true)}
                  onSkip={() => decide(false)}
                  onBack={() => setCursor((c) => Math.max(0, c - 1))}
                  done={pending === 0}
                />
              ) : (
                <Panel className="!p-0 overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3">
                    <span className="text-sm text-ink-2">Change anything that’s wrong, then tick each line. <Sparkles size={12} className="inline text-brass" /> = from your earlier choices, <ArrowLeftRight size={12} className="inline" /> = recognised transfer.</span>
                    <button className="btn btn-ghost btn-sm" onClick={() => setRows((rs) => rs.map((r) => ({ ...r, reviewed: true })))}><CheckCheck size={14} /> Mark all as checked</button>
                  </div>
                  <ul>
                    {rows.map((r) => (
                      <li key={r.key} className={clsx('grid gap-2 border-b border-line/70 p-3 lg:grid-cols-[28px_minmax(0,1fr)_minmax(0,1.5fr)_110px] lg:items-start', !r.include && 'opacity-50')}>
                        <input type="checkbox" aria-label="Checked" className="mt-1 h-5 w-5 accent-[var(--pine)]" checked={r.reviewed} onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, reviewed: e.target.checked } : x)))} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 truncate font-medium">
                            {r.confidence === 'rule' && <Sparkles size={13} className="flex-none text-brass" />}
                            {r.confidence === 'transfer' && <ArrowLeftRight size={13} className="flex-none text-pine" />}
                            {r.confidence === 'ai' && <span className="flex-none rounded bg-brass-soft px-1.5 text-[11px] font-semibold text-ink" title={r.reason}>Claude</span>}
                            {r.description}
                          </div>
                          <div className="text-xs text-ink-2">
                            {format(parseISO(r.date), 'd MMM')}
                            {r.dup && <span className="ml-1.5 rounded bg-brass-soft px-1.5 text-[11px] text-ink">possible duplicate</span>}
                            {r.counterpart && <span className="ml-1.5 rounded bg-brass-soft px-1.5 text-[11px] text-ink">already recorded from another statement</span>}
                            {r.confidence === 'guess' && !r.counterpart && !r.dup && <span className="ml-1.5 rounded bg-brass-soft px-1.5 text-[11px] text-warn">please check</span>}
                          </div>
                        </div>
                        <LineEditor row={r} account={account} compact onPatch={(p) => patch(r.key, p)} />
                        <div className="flex items-center justify-between gap-2 lg:justify-end">
                          <span className={clsx('num font-semibold', r.signed > 0 && r.kind === 'income' && 'text-good', r.kind === 'transfer' && 'text-ink-2')}>{r.signed > 0 ? '+' : '−'}{fmt(Math.abs(r.signed))}</span>
                          <button className="btn btn-ghost btn-icon btn-sm" aria-label={r.include ? 'Leave out' : 'Include'} title={r.include ? 'Leave this line out' : 'Include this line'} onClick={() => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, include: !x.include, reviewed: true } : x)))}>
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

          {step === 3 && saved && (
            <Panel>
              <div className="flex flex-col items-center py-8 text-center">
                <motion.div initial={{ scale: 0.4, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', bounce: 0.5 }} className="mb-4 grid h-16 w-16 place-items-center rounded-full bg-good-soft text-good">
                  <Check size={30} strokeWidth={3} />
                </motion.div>
                <h2 className="text-2xl font-semibold">Saved {saved.n} transactions</h2>
                <p className="mt-1 max-w-sm text-sm text-ink-2">
                  {saved.transfers ? `${saved.transfers} of them are transfers, which don’t count as income or spending. ` : ''}Your choices were remembered for next month’s statement.
                </p>
                <div className="mt-5 flex gap-2">
                  <button className="btn btn-ghost" onClick={reset}>Import another account</button>
                  <button className="btn btn-primary" onClick={() => nav('/')}>See the overview</button>
                </div>
              </div>
            </Panel>
          )}
        </motion.div>
      </AnimatePresence>

      <Sheet open={aiOpen} onClose={() => setAiOpen(false)} title="Categorise with Claude" wide>
        {aiOpen && account && (
          <AiCategorise
            lines={aiLines.map(({ ok: _ok, ...l }) => l)}
            ctx={{ account, accounts, members: settings.members, categories: settings.categories, currency: settings.currency }}
            onApply={applyAi}
          />
        )}
      </Sheet>
      <Sheet open={addingAccount} onClose={() => setAddingAccount(false)} title="Add an account">
        <AccountForm onDone={(a) => { setAddingAccount(false); if (a) setAccountId(a.id); }} />
      </Sheet>
    </>
  );
}

/* ------------------------------------------------------------------ line editor */

/** Who a transfer line is with, from this statement's point of view. */
type Party = 'own' | 'joint' | string;

function partyOf(r: Row, me: string): Party {
  if (r.categoryId === TRANSFER.own) return r.paidBy === 'shared' || r.owner === 'shared' ? (me === 'shared' ? 'own' : 'joint') : 'own';
  if (r.categoryId === TRANSFER.pool) return me === 'shared' ? r.paidBy : 'joint';
  return r.paidBy === me ? r.owner : r.paidBy;
}

function retype(r: Row, type: LineType, me: string, cats: Category[]): Partial<Row> {
  const cat = (id: string) => cats.find((c) => c.id === id);
  if (type === 'transfer') return transferLine('own', r.signed, me);
  if (type === 'income') return { kind: 'income', categoryId: cat(r.categoryId)?.division === 'income' ? r.categoryId : 'other-income', paidBy: me, owner: me, goalId: undefined };
  if (type === 'saving') return { kind: 'saving', categoryId: 'saving', paidBy: me, owner: me };
  const keep = cat(r.categoryId);
  const id = keep && r.kind === 'expense' ? keep.id : 'other';
  return { kind: 'expense', categoryId: id, paidBy: me, owner: me, goalId: undefined };
}

function describe(r: Row, members: Member[], fmt: (v: number) => string): string {
  const name = (id: string) => (id === 'shared' ? 'the joint account' : members.find((m) => m.id === id)?.name ?? 'someone');
  const amt = fmt(Math.abs(r.signed));
  if (r.categoryId === TRANSFER.family) return `${name(r.paidBy)} gave ${name(r.owner)} ${amt}. Not income or spending; fair share counts it as ${name(r.paidBy)} paying ${name(r.owner)}.`;
  if (r.categoryId === TRANSFER.pool) return `${name(r.paidBy)} put ${amt} into the joint account. Spending from it is credited to whoever funded it.`;
  if (r.categoryId === TRANSFER.own) return 'Money moved between your own accounts. Not counted as income or spending.';
  if (r.kind === 'saving') return 'Counted as saving, not spending.';
  if (r.kind === 'income') return 'Counted as income.';
  return r.owner === 'shared' ? 'Shared spending, split by your agreed percentages.' : `Spending for ${name(r.owner)}.`;
}

function LineEditor({ row, account, compact, onPatch }: { row: Row; account: BankAccount; compact?: boolean; onPatch: (p: Partial<Row>) => void }) {
  const { settings } = useStore();
  const fmt = useMoney();
  const me = account.owner;
  const type = typeOf(row);
  const parties = [
    { id: 'own', label: me === 'shared' ? 'another joint account' : 'my other account or card' },
    ...(me !== 'shared' ? [{ id: 'joint', label: 'the joint account' }] : []),
    ...settings.members.filter((m) => m.id !== me).map((m) => ({ id: m.id, label: m.name })),
  ];
  const setType = (t: LineType) => {
    const p = retype(row, t, me, settings.categories);
    if (t === 'transfer') {
      // Prefer a family member if the line already names one
      const named = settings.members.find((m) => m.id !== me && new RegExp(`\\b${m.name.split(/\s+/)[0]}\\b`, 'i').test(row.description));
      Object.assign(p, transferLine(named ? named.id : 'own', row.signed, me));
    }
    onPatch(p);
  };
  const setCat = (id: string) => {
    const c = settings.categories.find((x) => x.id === id)!;
    const kind = kindFor(c, row.signed);
    onPatch({ categoryId: id, kind, owner: c.division === 'home' || c.division === 'auto' ? 'shared' : c.division === 'income' ? me : row.owner, goalId: kind === 'saving' ? row.goalId : undefined });
  };

  return (
    <div className="grid min-w-0 gap-2">
      <div className="scroll-x">
        <Seg size="sm" value={type} onChange={setType} options={[{ value: 'spend', label: 'Spending' }, { value: 'income', label: 'Income' }, { value: 'saving', label: 'Saving' }, { value: 'transfer', label: 'Transfer' }]} />
      </div>
      {type === 'transfer' ? (
        <div>
          {!compact && <span className="label">{row.signed > 0 ? 'Where did it come from?' : 'Where did it go?'}</span>}
          <select className={clsx('field', compact && '!h-9 text-sm')} value={partyOf(row, me)} onChange={(e) => onPatch(transferLine(e.target.value, row.signed, me))} aria-label="Transfer with">
            {parties.map((p) => <option key={p.id} value={p.id}>{row.signed > 0 ? 'From ' : 'To '}{p.label}</option>)}
          </select>
        </div>
      ) : (
        <div className={clsx('grid gap-2', compact ? 'grid-cols-2' : 'grid-cols-1')}>
          <div>
            {!compact && <span className="label">Category</span>}
            <CategorySelect value={row.categoryId} onChange={setCat} className={compact ? '!h-9 text-sm' : ''} />
          </div>
          {type === 'saving' ? (
            <div>
              {!compact && <span className="label">Savings goal</span>}
              <GoalSelect value={row.goalId} owner={row.owner} onChange={(v) => onPatch({ goalId: v })} />
            </div>
          ) : type === 'spend' ? (
            <div>
              {!compact && <span className="label">Belongs to</span>}
              <OwnerSelect value={row.owner} onChange={(v) => onPatch({ owner: v })} />
            </div>
          ) : null}
        </div>
      )}
      <p className="flex items-start gap-1.5 text-xs text-ink-2">
        {type === 'transfer' && <span className="mt-px">{TRANSFER_INFO[row.categoryId]?.emoji}</span>}
        {describe(row, settings.members, fmt)}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */

function DropZone({ onFile, busy, disabled }: { onFile: (f: File) => void; busy: boolean; disabled?: boolean }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <motion.div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f && !disabled) onFile(f); }}
      onClick={() => !disabled && input.current?.click()}
      animate={{ scale: over ? 1.01 : 1 }}
      className={clsx('flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors', over ? 'border-brass bg-brass-soft' : 'border-line hover:bg-surface-2/60', disabled && 'pointer-events-none opacity-50')}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && input.current?.click()}
    >
      <div className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-pine text-on-pine">
        {busy ? <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}><Upload size={24} /></motion.div> : <FileSpreadsheet size={24} />}
      </div>
      <div className="font-semibold">{busy ? 'Reading your statement…' : disabled ? 'Choose the account first' : 'Drop a statement here, or tap to choose'}</div>
      <div className="mt-1 text-sm text-ink-2">CSV, XLSX or PDF</div>
      <input ref={input} type="file" hidden accept=".csv,.txt,.xlsx,.xls,.pdf" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
    </motion.div>
  );
}

function ReviewCard({ row, index, total, fmt, account, onPatch, onKeep, onSkip, onBack, done }: {
  row?: Row; index: number; total: number; fmt: (v: number) => string; done: boolean; account: BankAccount;
  onPatch: (p: Partial<Row>) => void; onKeep: () => void; onSkip: () => void; onBack: () => void;
}) {
  if (!row) return null;
  const why =
    row.counterpart ? 'Already recorded from another statement'
    : row.confidence === 'transfer' ? `Recognised: ${row.reason}`
    : row.confidence === 'ai' ? `Claude: ${row.reason || 'suggested'}`
    : row.confidence === 'rule' ? 'Matched one of your earlier choices'
    : row.confidence === 'keyword' ? 'Guessed from the shop name'
    : row.reason ?? 'No match. Please check this one.';
  return (
    <div className="mx-auto w-full max-w-xl">
      {done && <p className="mb-3 rounded-xl bg-good-soft px-3 py-2 text-center text-sm text-good">All lines checked. Press “Save” above, or keep browsing to change anything.</p>}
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
          <div className={clsx('num mt-1 text-4xl font-semibold', row.signed > 0 && row.kind === 'income' && 'text-good', row.kind === 'transfer' && 'text-ink-2')}>{row.signed > 0 ? '+' : '−'}{fmt(Math.abs(row.signed))}</div>
          {row.dup && <p className="mt-2 rounded-lg bg-brass-soft px-2.5 py-1.5 text-xs">This looks like a transaction you’ve already saved. It’s left out unless you keep it.</p>}
          {row.counterpart && (
            <p className="mt-2 flex gap-1.5 rounded-lg bg-brass-soft px-2.5 py-1.5 text-xs">
              <Link2 size={13} className="mt-px flex-none" />
              This is the other side of “{row.counterpart.description}” ({format(parseISO(row.counterpart.date), 'd MMM')}), already saved from another statement. It’s left out so the money isn’t counted twice.
            </p>
          )}
          <p className={clsx('mt-3 flex items-center gap-1.5 text-xs', row.confidence === 'guess' && !row.counterpart ? 'text-warn' : 'text-ink-2')}>
            {row.confidence === 'transfer' ? <ArrowLeftRight size={13} /> : <Sparkles size={13} />} {why}
          </p>
          <div className="mt-3"><LineEditor row={row} account={account} onPatch={onPatch} /></div>
          <div className="mt-5 grid grid-cols-[auto_1fr_1fr] gap-2">
            <button className="btn btn-ghost btn-icon" onClick={onBack} disabled={index === 0} aria-label="Previous line"><ArrowLeft size={16} /></button>
            <button className="btn btn-ghost" onClick={onSkip}><X size={16} /> Leave out</button>
            <button className="btn btn-primary" onClick={onKeep}><Check size={16} /> {row.counterpart && !row.include ? 'Keep anyway' : 'Looks right'}</button>
          </div>
          <p className="mt-3 hidden text-center text-xs text-ink-3 sm:block">Enter = looks right · X = leave out · ← → move</p>
          <p className="mt-3 text-center text-xs text-ink-3 sm:hidden">Swipe right to keep, left to leave out</p>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
