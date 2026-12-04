import { Check, Copy, Download, Link2, Moon, Plus, Sun, SunMoon, Trash2, Upload, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHead } from '../components/Layout';
import { Panel, Seg } from '../components/ui';
import { connectLink } from '../lib/api';
import { demoData } from '../lib/demo';
import { seriesVar } from '../lib/palette';
import { DIVISIONS, type Category, type Division } from '../lib/types';
import { uid } from '../lib/util';
import { useStore } from '../store/store';

export const CURRENCIES = ['EUR', 'GBP', 'USD', 'INR', 'AED', 'CAD', 'AUD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'SGD', 'NZD', 'JPY'];

export default function Settings() {
  const st = useStore();
  const { settings, updateSettings, connection, connect, theme, setTheme, rules, deleteRule } = st;
  const [params, setParams] = useSearchParams();
  const [url, setUrl] = useState(connection?.url ?? '');
  const [token, setToken] = useState(connection?.token ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [newCat, setNewCat] = useState<Category>({ id: '', name: '', division: 'home', emoji: '🏷️' });

  // One-tap device connect: #/settings?connect=<base64>
  useEffect(() => {
    const c = params.get('connect');
    if (!c) return;
    try {
      const parsed = JSON.parse(atob(c));
      setUrl(parsed.url);
      setToken(parsed.token);
      setParams({}, { replace: true });
      void doConnect(parsed.url, parsed.token);
    } catch {
      setMsg({ ok: false, text: 'That connect link is damaged. Ask for a new one.' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const doConnect = async (u = url, t = token) => {
    setMsg(null);
    try {
      await connect({ url: u.trim(), token: t.trim() });
      setMsg({ ok: true, text: 'Connected. Everything now saves to your Google Sheet.' });
    } catch (e) {
      setMsg({ ok: false, text: `Couldn’t connect: ${(e as Error).message}` });
    }
  };

  const members = settings.members;
  const addMember = () => {
    const slot = [0, 1, 2, 3, 4, 5, 6, 7].find((s) => !members.some((m) => m.slot === s)) ?? members.length;
    updateSettings({ members: [...members, { id: uid(), name: `Member ${members.length + 1}`, share: 0, slot }] });
  };
  const removeMember = (id: string) => {
    if (st.transactions.some((t) => t.paidBy === id || t.owner === id)) return alert('This person has transactions. Move or delete those first.');
    const rest = members.filter((m) => m.id !== id);
    const gone = members.find((m) => m.id === id)!.share;
    rest[0] = { ...rest[0], share: rest[0].share + gone };
    updateSettings({ members: rest });
  };

  const exportJson = () => {
    const { transactions, budgets, goals, rules } = st;
    const blob = new Blob([JSON.stringify({ settings, transactions, budgets, goals, rules }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `hearth-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  const importJson = async (f: File) => {
    const d = JSON.parse(await f.text());
    if (!confirm('Replace everything on this device with this backup?')) return;
    st.replaceAll(d);
  };

  return (
    <>
      <PageHead title="Settings" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Household">
          <div className="grid gap-3">
            <div><label className="label" htmlFor="hh">Name</label><input id="hh" className="field" defaultValue={settings.householdName} onBlur={(e) => updateSettings({ householdName: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="cur">Currency</label>
                <select id="cur" className="field" value={settings.currency} onChange={(e) => updateSettings({ currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
              </div>
              <div>
                <span className="label">Appearance</span>
                <Seg value={theme} onChange={setTheme} options={[{ value: 'system', label: <SunMoon size={14} /> }, { value: 'light', label: <Sun size={14} /> }, { value: 'dark', label: <Moon size={14} /> }]} />
              </div>
            </div>
          </div>
        </Panel>

        <Panel title="People" sub="Everyone who shares the household. Shares are set on the Fair share page." action={<button className="btn btn-ghost btn-sm" onClick={addMember}><UserPlus size={14} /> Add person</button>}>
          <ul className="space-y-2">
            {members.map((m) => (
              <li key={m.id} className="flex items-center gap-2">
                <span className="dot !h-3 !w-3" style={{ background: seriesVar(m.slot) }} />
                <input className="field flex-1" defaultValue={m.name} onBlur={(e) => updateSettings({ members: members.map((x) => (x.id === m.id ? { ...x, name: e.target.value || x.name } : x)) })} aria-label="Name" />
                <span className="w-14 text-right text-sm text-ink-2">{m.share}%</span>
                <button className="btn btn-ghost btn-icon btn-sm" disabled={members.length <= 1} onClick={() => removeMember(m.id)} aria-label={`Remove ${m.name}`}><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Google Sheet" sub={connection ? 'Connected. Changes save to the sheet and both of you see the same numbers.' : 'Right now everything is saved on this device only. Connect a sheet to share it between your laptops and phones.'} className="lg:col-span-2">
          <div className="grid gap-5 lg:grid-cols-2">
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-2">
              <li>Create a new Google Sheet in your Drive.</li>
              <li>Open <b>Extensions → Apps Script</b>, delete the sample code, and paste the code from <code className="rounded bg-surface-2 px-1">apps-script/Code.gs</code> in this project.</li>
              <li>Choose the <b>setup</b> function and press <b>Run</b>. Allow access. The log shows your <b>access key</b>.</li>
              <li><b>Deploy → New deployment → Web app</b>, execute as <b>Me</b>, access <b>Anyone</b>. Copy the URL ending in <code>/exec</code>.</li>
              <li>Paste both below and press Connect. Then send the connect link to your partner’s phone.</li>
            </ol>
            <div className="grid content-start gap-3">
              <div><label className="label" htmlFor="url">Web app URL</label><input id="url" className="field" placeholder="https://script.google.com/macros/s/…/exec" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
              <div><label className="label" htmlFor="tok">Access key</label><input id="tok" className="field" type="password" value={token} onChange={(e) => setToken(e.target.value)} /></div>
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-primary" disabled={!url || !token || st.sync === 'syncing'} onClick={() => void doConnect()}><Link2 size={16} /> {connection ? 'Reconnect' : 'Connect'}</button>
                {connection && (
                  <>
                    <button className="btn btn-ghost" onClick={() => { void navigator.clipboard.writeText(connectLink(connection)); setCopied(true); setTimeout(() => setCopied(false), 1800); }}>
                      {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy connect link'}
                    </button>
                    <button className="btn btn-ghost text-bad" onClick={() => void connect(null)}>Disconnect</button>
                  </>
                )}
              </div>
              {msg && <p className={`rounded-xl px-3 py-2 text-sm ${msg.ok ? 'bg-good-soft text-good' : 'bg-bad-soft text-bad'}`}>{msg.text}</p>}
              {connection && <p className="text-xs text-ink-2">The connect link contains your access key. Send it only to your partner, for example in a private chat.</p>}
            </div>
          </div>
        </Panel>

        <Panel title="Categories" sub="Add your own; they appear in every category picker.">
          <form className="mb-3 grid grid-cols-[56px_1fr_120px_auto] gap-2" onSubmit={(e) => { e.preventDefault(); if (!newCat.name) return; updateSettings({ categories: [...settings.categories, { ...newCat, id: 'c-' + uid() }] }); setNewCat({ ...newCat, name: '' }); }}>
            <input className="field text-center" value={newCat.emoji} onChange={(e) => setNewCat({ ...newCat, emoji: e.target.value })} aria-label="Icon" />
            <input className="field" placeholder="e.g. Childcare" value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} aria-label="Category name" />
            <select className="field" value={newCat.division} onChange={(e) => setNewCat({ ...newCat, division: e.target.value as Division })} aria-label="Division">{DIVISIONS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            <button className="btn btn-primary btn-icon" aria-label="Add category"><Plus size={16} /></button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {settings.categories.map((c) => (
              <span key={c.id} className="chip">
                {c.emoji} {c.name}
                {c.id.startsWith('c-') && <button onClick={() => updateSettings({ categories: settings.categories.filter((x) => x.id !== c.id) })} aria-label={`Delete ${c.name}`} className="ml-0.5 hover:text-bad">×</button>}
              </span>
            ))}
          </div>
        </Panel>

        <Panel title="Learned shops" sub={`${rules.length} shops remembered from your imports. Remove one to have it asked again.`}>
          {rules.length ? (
            <ul className="max-h-64 divide-y divide-line/70 overflow-y-auto text-sm">
              {rules.map((r) => {
                const c = settings.categories.find((x) => x.id === r.categoryId);
                return (
                  <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="truncate">“{r.match}” → {c?.emoji} {c?.name}</span>
                    <button className="btn btn-ghost btn-icon btn-sm" onClick={() => deleteRule(r.id)} aria-label="Forget"><Trash2 size={13} /></button>
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-sm text-ink-2">Import a statement and confirm the lines; the shops will appear here.</p>}
        </Panel>

        <Panel title="Your data" className="lg:col-span-2">
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-ghost" onClick={exportJson}><Download size={16} /> Download a backup</button>
            <label className="btn btn-ghost"><Upload size={16} /> Restore a backup<input type="file" hidden accept=".json" onChange={(e) => e.target.files?.[0] && void importJson(e.target.files[0])} /></label>
            <button className="btn btn-ghost" onClick={() => { if (confirm('Add six months of sample data? You can erase it again below.')) { const d = demoData(members); st.addTxns(d.transactions); st.upsertBudgets(d.budgets); d.goals.forEach(st.upsertGoal); } }}>Load sample data</button>
            <button className="btn btn-ghost text-bad" onClick={() => { const demo = st.transactions.filter((t) => t.source === 'demo').map((t) => t.id); if (demo.length && confirm(`Remove ${demo.length} sample transactions?`)) st.deleteTxns(demo); }}>Remove sample data</button>
          </div>
        </Panel>
      </div>
    </>
  );
}
