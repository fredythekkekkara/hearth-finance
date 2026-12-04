import type { Budget, Connection, Goal, Member, Rule, Settings, Txn } from './types';

export type Table = 'Transactions' | 'Budgets' | 'Goals' | 'Rules' | 'Accounts';
export type Op =
  | { op: 'upsert'; table: Table; rows: object[] }
  | { op: 'delete'; table: Table; ids: string[]; confirm?: string }
  | { op: 'settings'; value: Partial<Settings> };

export interface Remote {
  accounts: Member[];
  transactions: Txn[];
  budgets: Budget[];
  goals: Goal[];
  rules: Rule[];
  settings: Partial<Settings> | null;
}

export class SessionEnded extends Error {}

/** Every call is a POST with text/plain so Apps Script needs no CORS preflight, and nothing sensitive sits in a URL. */
async function call<T>(c: Connection, body: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(c.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ key: c.token, ...body }),
    });
  } catch {
    throw new Error('Couldn’t reach the sheet. Check your internet connection and the web app URL.');
  }
  if (!res.ok) throw new Error(`The sheet answered ${res.status}. Check the web app URL.`);
  let data: { ok: boolean; error?: string } & T;
  try {
    data = await res.json();
  } catch {
    throw new Error('That URL didn’t answer like a Hearth sheet. Use the web app URL ending in /exec.');
  }
  if (!data.ok) {
    const msg = data.error ?? 'The sheet refused the request.';
    if (/sign in again|session has ended|no longer exists/i.test(msg)) throw new SessionEnded(msg);
    throw new Error(msg);
  }
  return data;
}

export const listAccounts = (c: Connection) =>
  call<{ familyName: string; accounts: Pick<Member, 'id' | 'name' | 'role' | 'slot'>[] }>(c, { action: 'accounts' });

export const login = (c: Connection, accountId: string, pin: string) =>
  call<{ token: string }>(c, { action: 'login', accountId, pin }).then((r) => r.token);

export const logout = (c: Connection, session: string) => call(c, { action: 'logout', session }).catch(() => undefined);

/** Re-check the signed-in person's PIN on the sheet; returns a single-use confirmation for a bulk delete. */
export const confirmPin = (c: Connection, session: string, pin: string) =>
  call<{ confirm: string }>(c, { action: 'confirm', session, pin }).then((r) => r.confirm);

/** Claude categorising through the family sheet: the API key stays in the sheet's script settings. */
export const aiStatus = (c: Connection, session: string) => call<{ hasKey: boolean; usedToday: number; limit: number }>(c, { action: 'aiStatus', session });
export const setAiKey = (c: Connection, session: string, apiKey: string) => call(c, { action: 'setAiKey', session, apiKey });
export const aiClassify = (c: Connection, session: string, req: { system: string; user: string; schema: object }) =>
  call<{ text: string }>(c, { action: 'ai', session, ...req }).then((r) => r.text);

export const bootstrap = (c: Connection, accountId: string, data: object) =>
  call<{ token: string }>(c, { action: 'bootstrap', accountId, data }).then((r) => r.token);

export const pull = (c: Connection, session: string) => call<{ data: Remote }>(c, { action: 'pull', session }).then((r) => r.data);

export async function push(c: Connection, session: string, ops: Op[]) {
  if (!ops.length) return;
  await call(c, { action: 'push', session, ops });
}

/** Invite link for a family member's device. The family key travels in the URL hash, which browsers never send to a server. */
export const inviteLink = (c: Connection) =>
  `${location.origin}${location.pathname}#/join?c=${btoa(JSON.stringify(c))}`;

export function parseInvite(text: string): Connection | null {
  const m = text.match(/[?&]c=([A-Za-z0-9+/=_-]+)/) ?? text.match(/[?&]connect=([A-Za-z0-9+/=_-]+)/);
  if (!m) return null;
  try {
    const c = JSON.parse(atob(decodeURIComponent(m[1])));
    return c.url && c.token ? c : null;
  } catch {
    return null;
  }
}
