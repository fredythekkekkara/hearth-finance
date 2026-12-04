import { motion } from 'motion/react';
import { Check, ClipboardCopy, ClipboardPaste, Loader2, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { aiClassify, aiStatus } from '../lib/api';
import { AI_CHUNK, buildRequest, callWithDeviceKey, copyText, deviceKey, interpret, parseReply, type AiContext, type AiLine, type Labelled } from '../lib/ai';
import { transferLine } from '../lib/categorize';
import { useStore } from '../store/store';
import { Seg } from './ui';

interface Props {
  /** Lines Claude may label (already-excluded lines are never sent). */
  lines: AiLine[];
  ctx: AiContext;
  onApply: (updates: Map<number, Labelled>) => void;
}

type Mode = 'auto' | 'paste';

export function AiCategorise({ lines, ctx, onApply }: Props) {
  const { connection, session } = useStore();
  const [sheetKey, setSheetKey] = useState<boolean | null>(connection ? null : false);
  const hasDeviceKey = !!deviceKey.get();
  const [mode, setMode] = useState<Mode>('auto');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ labelled: number; ignored: number } | null>(null);
  const [error, setError] = useState('');
  const [pasted, setPasted] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (connection && session?.token) aiStatus(connection, session.token).then((s) => setSheetKey(s.hasKey)).catch(() => setSheetKey(false));
  }, [connection, session?.token]);

  const canAuto = sheetKey || hasDeviceKey;
  useEffect(() => {
    if (sheetKey === false && !hasDeviceKey) setMode('paste');
  }, [sheetKey, hasDeviceKey]);

  const allowed = new Map(lines.map((l) => [l.i, { signed: l.signed }]));
  const finish = (raw: unknown[], all: Map<number, Labelled>) => {
    const { updates, ignored } = interpret(raw, allowed, ctx, transferLine);
    updates.forEach((v, k) => all.set(k, v));
    return ignored;
  };

  const runAuto = async () => {
    setError('');
    setResult(null);
    const chunks: AiLine[][] = [];
    for (let i = 0; i < lines.length; i += AI_CHUNK) chunks.push(lines.slice(i, i + AI_CHUNK));
    const all = new Map<number, Labelled>();
    let ignored = 0;
    setProgress({ done: 0, total: chunks.length });
    try {
      for (const [n, chunk] of chunks.entries()) {
        const req = buildRequest(chunk, ctx);
        const text = sheetKey && connection && session?.token ? await aiClassify(connection, session.token, req) : await callWithDeviceKey(req, deviceKey.get());
        ignored += finish(parseReply(text).lines, all);
        setProgress({ done: n + 1, total: chunks.length });
      }
      onApply(all);
      setResult({ labelled: all.size, ignored });
    } catch (e) {
      // Whatever came back before the error is still applied.
      if (all.size) onApply(all);
      setError((e as Error).message);
    } finally {
      setProgress(null);
    }
  };

  const applyPasted = () => {
    setError('');
    setResult(null);
    try {
      const all = new Map<number, Labelled>();
      const ignored = finish(parseReply(pasted).lines, all);
      if (!all.size) throw new Error('None of the answers matched these lines. Copy the request again and paste Claude’s full reply.');
      onApply(all);
      setResult({ labelled: all.size, ignored });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const missing = result ? lines.length - result.labelled : 0;

  return (
    <div className="grid gap-4">
      <p className="text-sm text-ink-2">
        Claude Haiku suggests a type, category and owner for <b className="text-ink">{lines.length} lines</b>. It only labels lines: amounts, dates and descriptions stay exactly as on your statement, nothing is added or removed, and lines already left out (duplicates and the other side of transfers) aren’t sent. You still check every line before saving.
      </p>

      <Seg value={mode} onChange={setMode} options={[{ value: 'auto', label: <span className="flex items-center gap-1.5"><Sparkles size={14} /> Automatic</span> }, { value: 'paste', label: <span className="flex items-center gap-1.5"><ClipboardPaste size={14} /> Copy & paste</span> }]} />

      {mode === 'auto' ? (
        canAuto ? (
          <div className="grid gap-3">
            <p className="text-xs text-ink-2">
              Sent to Anthropic: each line’s date, amount and description, plus your category names, family first names and account names. Uses {sheetKey ? 'the family’s API key stored in your Google Sheet' : 'the API key saved on this device'}. Costs well under one cent per statement.
            </p>
            <button className="btn btn-primary" onClick={() => void runAuto()} disabled={!!progress || !lines.length}>
              {progress ? <><Loader2 size={16} className="animate-spin" /> Categorising… {progress.done}/{progress.total}</> : <><Sparkles size={16} /> Categorise {lines.length} lines</>}
            </button>
          </div>
        ) : sheetKey === null ? (
          <div className="grid place-items-center py-4 text-ink-2"><Loader2 className="animate-spin" /></div>
        ) : (
          <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm">
            No Claude API key is set up yet. Add one in <Link className="font-semibold underline" to="/settings">Settings → Claude categorising</Link>, or use Copy & paste with your Claude app.
          </p>
        )
      ) : (
        <div className="grid gap-3">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-2">
            <li>Copy the request and paste it into Claude (the app or claude.ai).</li>
            <li>Copy Claude’s whole reply and paste it below.</li>
          </ol>
          <button className="btn btn-ghost" onClick={() => { void navigator.clipboard.writeText(copyText(buildRequest(lines, ctx))); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
            {copied ? <Check size={16} /> : <ClipboardCopy size={16} />} {copied ? 'Copied: now paste it into Claude' : `Copy request for ${lines.length} lines`}
          </button>
          <textarea className="field !h-32 py-2 font-mono text-xs" placeholder='Paste Claude’s reply here: {"lines":[…]}' value={pasted} onChange={(e) => setPasted(e.target.value)} aria-label="Claude’s reply" />
          <button className="btn btn-primary" disabled={!pasted.trim()} onClick={applyPasted}><Check size={16} /> Apply Claude’s answer</button>
        </div>
      )}

      {error && <p className="rounded-xl bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}
      {result && (
        <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl bg-good-soft px-3 py-2 text-sm text-good">
          ✓ Claude labelled {result.labelled} of {lines.length} lines.
          {missing > 0 && ` ${missing} kept their earlier suggestion.`}
          {result.ignored > 0 && ` ${result.ignored} ${result.ignored === 1 ? 'answer' : 'answers'} didn’t fit your lines or categories and ${result.ignored === 1 ? 'was' : 'were'} ignored.`} Look through them and tick each one.
        </motion.p>
      )}
    </div>
  );
}
