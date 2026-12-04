import { Check, Copy, Download, Link2, Moon, Plus, Sun, SunMoon, Trash2, Upload, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHead } from '../components/Layout';
import { AiSettings } from '../components/AiSettings';
import { Panel, Seg } from '../components/ui';
import { inviteLink } from '../lib/api';
import { demoData } from '../lib/demo';
import { DIVISIONS, type Category, type Division } from '../lib/types';
import { uid } from '../lib/util';
import { usePerms, useStore } from '../store/store';

export const CURRENCIES = ['EUR', 'GBP', 'USD', 'INR', 'AED', 'CAD', 'AUD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'SGD', 'NZD', 'JPY'];

export default function Settings() {
  const st = useStore();
  const { settings, updateSettings, connection, connect, disconnect, theme, setTheme, rules, deleteRule } = st;
  const { isAdmin, canManage, canWrite } = usePerms();
  const [url, setUrl] = useState(connection?.url ?? '');
  const [token, setToken] = useState(connection?.token ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [newCat, setNewCat] = useState<Category>({ id: '', name: '', division: 'home', emoji: '🏷️' });

  const doConnect = async () => {
    setMsg(null);
    try {
      const r = await connect({ url: url.trim(), token: token.trim() });
      if (r === 'has-family') {
        setMsg({ ok: false, text: 'This sheet already belongs to a family. To use it, remove the family from this device (bottom of this page) and join with the invite link instead.' });
      } else {
        setMsg({ ok: true, text: 'Connected. Your family and data are now in the Google Sheet. Copy the invite link for everyone else.' });
      }
    } catch (e) {
      setMsg({ ok: false, text: `Couldn’t connect: ${(e as Error).message}` });
    }
  };

  const exportJson = () => {
    const { transactions, budgets, goals, rules } = st;
    const safe = { ...settings, members: settings.members.map(({ pinHash: _h, salt: _s, ...m }) => m) };
    const blob = new Blob([JSON.stringify({ settings: safe, transactions, budgets, goals, rules }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `hearth-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  const importJson = async (f: File) => {
    const d = JSON.parse(await f.text());
    if (!confirm('Replace all transactions, budgets, goals and learned shops with this backup? People and PINs stay as they are.')) return;
    st.replaceAll({ transactions: d.transactions ?? [], budgets: d.budgets ?? [], goals: d.goals ?? [], rules: d.rules ?? [] });
  };

  return (
    <>
      <PageHead title="Settings" sub="People, roles and family details are on the Family page.">
        <Link to="/family" className="btn btn-ghost"><Users size={16} /> Family</Link>
      </PageHead>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="This device">
          <span className="label">Appearance</span>
          <Seg value={theme} onChange={setTheme} options={[{ value: 'system', label: <span className="flex items-center gap-1.5"><SunMoon size={14} /> Automatic</span> }, { value: 'light', label: <span className="flex items-center gap-1.5"><Sun size={14} /> Light</span> }, { value: 'dark', label: <span className="flex items-center gap-1.5"><Moon size={14} /> Dark</span> }]} />
          <p className="mt-3 text-xs text-ink-2">Hearth signs you out after 15 minutes without use, so a shared laptop or phone asks for a PIN again.</p>
        </Panel>

        <Panel title="Learned shops" sub={`${rules.length} shops remembered from your imports. Remove one to have it asked again.`}>
          {rules.length ? (
            <ul className="max-h-48 divide-y divide-line/70 overflow-y-auto text-sm">
              {rules.map((r) => {
                const c = settings.categories.find((x) => x.id === r.categoryId);
                return (
                  <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="truncate">“{r.match}” → {c?.emoji} {c?.name}</span>
                    {canWrite && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => deleteRule(r.id)} aria-label="Forget"><Trash2 size={13} /></button>}
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-sm text-ink-2">Import a statement and confirm the lines; the shops will appear here.</p>}
        </Panel>

        <Panel title="Google Sheet" className="lg:col-span-2" sub={connection ? 'Connected. Everyone’s changes save to the sheet, and each device shows the same numbers.' : 'Right now this family is saved on this device only. Connect a Google Sheet to use it on everyone’s phones and laptops.'}>
          {!isAdmin ? (
            <p className="text-sm text-ink-2">{connection ? 'Your admin manages the sheet connection.' : 'Ask your admin to connect a Google Sheet.'}</p>
          ) : (
            <div className="grid gap-5 lg:grid-cols-2">
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-2">
                <li>Create a new Google Sheet in your Drive.</li>
                <li>Open <b>Extensions → Apps Script</b>, delete the sample code, and paste in <code className="rounded bg-surface-2 px-1">apps-script/Code.gs</code> from the project.</li>
                <li>Choose the <b>setup</b> function and press <b>Run</b>. Allow access. The log shows your <b>family key</b>.</li>
                <li><b>Deploy → New deployment → Web app</b>, execute as <b>Me</b>, access <b>Anyone</b>. Copy the URL ending in <code>/exec</code>.</li>
                <li>Paste both here and press Connect. Then copy the invite link and send it to your family.</li>
              </ol>
              <div className="grid content-start gap-3">
                <div><label className="label" htmlFor="url">Web app URL</label><input id="url" className="field" placeholder="https://script.google.com/macros/s/…/exec" value={url} onChange={(e) => setUrl(e.target.value)} disabled={!!connection} /></div>
                <div><label className="label" htmlFor="tok">Family key</label><input id="tok" className="field" type="password" value={token} onChange={(e) => setToken(e.target.value)} disabled={!!connection} /></div>
                <div className="flex flex-wrap gap-2">
                  {!connection ? (
                    <button className="btn btn-primary" disabled={!url || !token || st.sync === 'syncing'} onClick={() => void doConnect()}><Link2 size={16} /> {st.sync === 'syncing' ? 'Connecting…' : 'Connect'}</button>
                  ) : (
                    <>
                      <button className="btn btn-primary" onClick={() => { void navigator.clipboard.writeText(inviteLink(connection)); setCopied(true); setTimeout(() => setCopied(false), 1800); }}>
                        {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy invite link'}
                      </button>
                      <button className="btn btn-ghost text-bad" onClick={() => confirm('Stop syncing this device with the sheet? The sheet keeps its data. People on this device will set their PIN again at next sign-in.') && disconnect()}>Disconnect this device</button>
                    </>
                  )}
                </div>
                {msg && <p className={`rounded-xl px-3 py-2 text-sm ${msg.ok ? 'bg-good-soft text-good' : 'bg-bad-soft text-bad'}`}>{msg.text}</p>}
                <p className="text-xs text-ink-2">The family key lets a device reach the sheet; every person still needs their own PIN. PINs are stored in the sheet as salted hashes and checked by the sheet, never sent back to devices.</p>
              </div>
            </div>
          )}
        </Panel>

        <AiSettings />

        <Panel title="Categories" sub={canManage ? 'Add your own; they appear in every category picker.' : 'Only people who manage the family can add categories.'}>
          {canManage && (
            <form className="mb-3 grid grid-cols-[56px_1fr_120px_auto] gap-2" onSubmit={(e) => { e.preventDefault(); if (!newCat.name) return; updateSettings({ categories: [...settings.categories, { ...newCat, id: 'c-' + uid() }] }); setNewCat({ ...newCat, name: '' }); }}>
              <input className="field text-center" value={newCat.emoji} onChange={(e) => setNewCat({ ...newCat, emoji: e.target.value })} aria-label="Icon" />
              <input className="field" placeholder="e.g. Childcare" value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} aria-label="Category name" />
              <select className="field" value={newCat.division} onChange={(e) => setNewCat({ ...newCat, division: e.target.value as Division })} aria-label="Division">{DIVISIONS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
              <button className="btn btn-primary btn-icon" aria-label="Add category"><Plus size={16} /></button>
            </form>
          )}
          <div className="flex flex-wrap gap-1.5">
            {settings.categories.map((c) => (
              <span key={c.id} className="chip">
                {c.emoji} {c.name}
                {canManage && c.id.startsWith('c-') && <button onClick={() => updateSettings({ categories: settings.categories.filter((x) => x.id !== c.id) })} aria-label={`Delete ${c.name}`} className="ml-0.5 hover:text-bad">×</button>}
              </span>
            ))}
          </div>
        </Panel>

        <Panel title="Your data">
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-ghost" onClick={exportJson}><Download size={16} /> Download a backup</button>
            {isAdmin && <label className="btn btn-ghost"><Upload size={16} /> Restore a backup<input type="file" hidden accept=".json" onChange={(e) => e.target.files?.[0] && void importJson(e.target.files[0])} /></label>}
            {canWrite && (
              <button className="btn btn-ghost" onClick={() => { if (confirm('Add six months of sample data? You can remove it again here.')) { const d = demoData(settings.members.filter((m) => m.role !== 'viewer')); st.addTxns(d.transactions); st.upsertBudgets(d.budgets); d.goals.forEach(st.upsertGoal); } }}>Load sample data</button>
            )}
            {canWrite && (
              <button className="btn btn-ghost" onClick={() => { const demo = st.transactions.filter((t) => t.source === 'demo').map((t) => t.id); if (demo.length && confirm(`Remove ${demo.length} sample transactions?`)) st.deleteTxns(demo); }}>Remove sample data</button>
            )}
          </div>
          <button className="mt-4 text-xs text-bad underline underline-offset-2" onClick={() => confirm(connection ? 'Remove this family from this device? The Google Sheet keeps everything.' : 'Delete this family and all its data from this device? This can’t be undone.') && st.eraseDevice()}>
            Remove this family from this device
          </button>
        </Panel>
      </div>
    </>
  );
}
