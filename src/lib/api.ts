import type { Budget, Connection, Goal, Rule, Settings, Txn } from './types';

export type Table = 'Transactions' | 'Budgets' | 'Goals' | 'Rules';
export type Op =
  | { op: 'upsert'; table: Table; rows: object[] }
  | { op: 'delete'; table: Table; ids: string[] }
  | { op: 'settings'; value: Partial<Settings> };

export interface Remote {
  transactions: Txn[];
  budgets: Budget[];
  goals: Goal[];
  rules: Rule[];
  settings: Partial<Settings> | null;
}

export async function pull(c: Connection): Promise<Remote> {
  const res = await fetch(`${c.url}?token=${encodeURIComponent(c.token)}&t=${Date.now()}`);
  if (!res.ok) throw new Error(`The sheet answered ${res.status}. Check the web app URL.`);
  const body = await res.json();
  if (!body.ok) throw new Error(body.error ?? 'The sheet refused the request.');
  return body.data;
}

export async function push(c: Connection, ops: Op[]) {
  if (!ops.length) return;
  // text/plain keeps this a "simple" request, so Apps Script needs no CORS preflight.
  const res = await fetch(c.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ token: c.token, ops }),
  });
  const body = await res.json();
  if (!body.ok) throw new Error(body.error ?? 'The sheet refused the change.');
}

/** A link that connects another device in one tap (the key travels in the URL hash, never to a server). */
export const connectLink = (c: Connection) =>
  `${location.origin}${location.pathname}#/settings?connect=${btoa(JSON.stringify(c))}`;
