import { Check, KeyRound, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { aiStatus, setAiKey } from '../lib/api';
import { deviceKey } from '../lib/ai';
import { usePerms, useStore } from '../store/store';
import { Panel } from './ui';

/** Where the Claude API key lives: in the family's Google Sheet (best), or on this device only. */
export function AiSettings() {
  const { connection, session } = useStore();
  const { isAdmin, canWrite } = usePerms();
  const [status, setStatus] = useState<{ hasKey: boolean; usedToday: number; limit: number } | null>(null);
  const [sheetInput, setSheetInput] = useState('');
  const [devInput, setDevInput] = useState('');
  const [hasDevice, setHasDevice] = useState(!!deviceKey.get());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = () => {
    if (connection && session?.token) aiStatus(connection, session.token).then(setStatus).catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  };
  useEffect(refresh, [connection, session?.token]);

  const saveSheet = async (key: string) => {
    setMsg(null);
    try {
      await setAiKey(connection!, session!.token!, key);
      setSheetInput('');
      setMsg({ ok: true, text: key ? 'Saved in your Google Sheet. Everyone who can import can now use Claude.' : 'Removed the key from the sheet.' });
      refresh();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  if (!canWrite) return null;
  return (
    <Panel title={<span className="flex items-center gap-2"><Sparkles size={17} className="text-brass" /> Claude categorising</span>} sub="Claude Haiku suggests categories when you import a statement. It never changes amounts and you check every line." className="lg:col-span-2">
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="grid content-start gap-3">
          <h3 className="text-sm font-semibold">Family key (in your Google Sheet)</h3>
          {!connection ? (
            <p className="text-sm text-ink-2">Connect a Google Sheet to store one key for the whole family. The key then stays in the sheet’s script settings and never reaches anyone’s phone.</p>
          ) : (
            <>
              <p className="text-sm">
                {status === null ? 'Checking…' : status.hasKey ? <span className="text-good">✓ A key is set. Used {status.usedToday} of {status.limit} requests today.</span> : <span className="text-ink-2">No key set yet.</span>}
              </p>
              {isAdmin ? (
                <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (sheetInput.trim()) void saveSheet(sheetInput.trim()); }}>
                  <input className="field min-w-[220px] flex-1" type="password" placeholder="sk-ant-…" value={sheetInput} onChange={(e) => setSheetInput(e.target.value)} aria-label="Claude API key for the family" autoComplete="off" />
                  <button className="btn btn-primary" disabled={!sheetInput.trim()}><KeyRound size={16} /> Save to sheet</button>
                  {status?.hasKey && <button type="button" className="btn btn-ghost text-bad" onClick={() => void saveSheet('')}><Trash2 size={16} /> Remove</button>}
                </form>
              ) : (
                <p className="text-xs text-ink-2">Only an admin can set the family key.</p>
              )}
            </>
          )}
        </div>
        <div className="grid content-start gap-3">
          <h3 className="text-sm font-semibold">Key on this device only</h3>
          <p className="text-sm text-ink-2">For a family without a sheet, or to use your own key. It’s saved in this browser and sent only to Anthropic. Anyone using this browser profile could read it, so use it on your own devices only.</p>
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (devInput.trim()) { deviceKey.set(devInput); setDevInput(''); setHasDevice(true); setMsg({ ok: true, text: 'Saved on this device.' }); } }}>
            <input className="field min-w-[220px] flex-1" type="password" placeholder={hasDevice ? 'A key is saved. Paste a new one to replace it' : 'sk-ant-…'} value={devInput} onChange={(e) => setDevInput(e.target.value)} aria-label="Claude API key for this device" autoComplete="off" />
            <button className="btn btn-ghost" disabled={!devInput.trim()}><Check size={16} /> Save on this device</button>
            {hasDevice && <button type="button" className="btn btn-ghost text-bad" onClick={() => { deviceKey.set(''); setHasDevice(false); setMsg({ ok: true, text: 'Removed from this device.' }); }}><Trash2 size={16} /> Remove</button>}
          </form>
        </div>
      </div>
      {msg && <p className={`mt-3 rounded-xl px-3 py-2 text-sm ${msg.ok ? 'bg-good-soft text-good' : 'bg-bad-soft text-bad'}`}>{msg.text}</p>}
      <p className="mt-3 text-xs text-ink-2">
        Create a key in the Claude Console at platform.claude.com, under API keys. API use is billed there, separately from a Claude app subscription. With Claude Haiku a month’s statement costs well under one cent. No key? Use “Copy & paste” in the importer with your Claude app instead.
      </p>
    </Panel>
  );
}
