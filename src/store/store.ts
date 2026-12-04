import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import * as api from '../lib/api';
import { hashPin, permsFor, pinFields, publicMember } from '../lib/auth';
import { defaultSettings } from '../lib/defaults';
import { demoData } from '../lib/demo';
import type { Budget, Connection, Goal, Member, Role, Rule, Session, Settings, Txn } from '../lib/types';
import { shiftMonth, thisMonth, uid } from '../lib/util';

type SyncState = 'local' | 'idle' | 'syncing' | 'error';

/** Sign out automatically after this long without use. */
export const AUTO_LOCK_MS = 15 * 60 * 1000;

export interface NewPerson {
  name: string;
  role: Role;
  pin: string;
  canManage?: boolean;
}

interface State {
  settings: Settings;
  transactions: Txn[];
  budgets: Budget[];
  goals: Goal[];
  rules: Rule[];
  connection: Connection | null;
  session: Session | null;
  lastAccountId?: string;
  lastActive: number;
  queue: api.Op[];
  sync: SyncState;
  syncError?: string;
  lastSync?: string;
  // view state
  month: string;
  lens: 'all' | 'shared' | string;
  theme: 'system' | 'light' | 'dark';

  setMonth: (m: string) => void;
  setLens: (l: State['lens']) => void;
  setTheme: (t: State['theme']) => void;
  touch: () => void;

  // family & accounts
  createFamily: (f: { familyName: string; currency: string; admin: { name: string; pin: string }; people: NewPerson[]; split: number[]; demo: boolean }) => Promise<void>;
  signIn: (accountId: string, pin: string) => Promise<void>;
  signOut: () => void;
  addMember: (p: NewPerson) => Promise<void>;
  updateMember: (id: string, patch: Partial<Pick<Member, 'name' | 'role' | 'canManage'>>) => void;
  setShares: (shares: Record<string, number>) => void;
  setPin: (id: string, pin: string) => Promise<void>;
  removeMember: (id: string) => void;

  // money
  addTxns: (t: Txn[]) => void;
  updateTxn: (t: Txn) => void;
  deleteTxns: (ids: string[]) => void;
  /** Delete many transactions after re-checking the signed-in person's PIN. */
  bulkDelete: (ids: string[], pin: string) => Promise<void>;
  upsertBudgets: (b: Budget[]) => void;
  deleteBudgets: (ids: string[]) => void;
  upsertGoal: (g: Goal) => void;
  deleteGoal: (id: string) => void;
  addRules: (r: Rule[]) => void;
  deleteRule: (id: string) => void;
  updateSettings: (patch: Partial<Omit<Settings, 'members'>>) => void;

  // sheet
  connect: (c: Connection) => Promise<'connected' | 'has-family'>;
  joinFamily: (c: Connection) => void;
  disconnect: () => void;
  syncNow: () => Promise<void>;
  replaceAll: (d: Pick<State, 'transactions' | 'budgets' | 'goals' | 'rules'> & { settings?: Settings }) => void;
  eraseDevice: () => void;
}

const upsertById = <T extends { id: string }>(list: T[], items: T[]) => {
  const map = new Map(list.map((x) => [x.id, x]));
  for (const i of items) map.set(i.id, { ...map.get(i.id), ...i });
  return [...map.values()];
};

/** Settings as stored remotely: people live in the Accounts table, not in Settings. */
const settingsForSheet = ({ members: _m, onboarded: _o, ...rest }: Settings) => rest;

/** A full account row for the sheet (with PIN hash). Only used for new people and bootstrap. */
const accountRow = (m: Member) => ({ ...m, createdAt: m.createdAt ?? new Date().toISOString() });

let flushTimer: ReturnType<typeof setTimeout> | undefined;

export const useStore = create<State>()(
  persist(
    (set, get) => {
      const me = () => get().settings.members.find((m) => m.id === get().session?.accountId);
      const perms = () => permsFor(me());
      const need = (ok: boolean, why: string) => {
        if (!ok) throw new Error(why);
      };

      const enqueue = (...ops: api.Op[]) => {
        if (!get().connection) return;
        set((s) => ({ queue: [...s.queue, ...ops] }));
        clearTimeout(flushTimer);
        flushTimer = setTimeout(() => void flush(), 700);
      };
      const up = (table: api.Table, rows: object[]): api.Op => ({ op: 'upsert', table, rows });
      const del = (table: api.Table, ids: string[]): api.Op => ({ op: 'delete', table, ids });

      const sessionEnded = (e: unknown) => {
        if (e instanceof api.SessionEnded) {
          set((s) => ({ session: null, lastAccountId: s.session?.accountId ?? s.lastAccountId, sync: 'error', syncError: e.message }));
          return true;
        }
        return false;
      };

      const flush = async () => {
        const { connection, queue, session } = get();
        if (!connection || !session?.token || !queue.length) return;
        set({ sync: 'syncing' });
        try {
          await api.push(connection, session.token, queue);
          set((s) => ({ queue: s.queue.slice(queue.length), sync: 'idle', syncError: undefined, lastSync: new Date().toISOString() }));
        } catch (e) {
          if (!sessionEnded(e)) set({ sync: 'error', syncError: (e as Error).message });
          // A change the sheet refused (e.g. no permission) would block everything after it: drop the queue head.
          if (!(e instanceof api.SessionEnded) && /only|viewers|must keep|needs a pin|needs your pin|confirmation has expired/i.test((e as Error).message)) set((s) => ({ queue: s.queue.slice(1) }));
        }
      };

      const applyRemote = (r: api.Remote) =>
        set((s) => ({
          transactions: r.transactions,
          budgets: r.budgets,
          goals: r.goals,
          rules: r.rules,
          settings: {
            ...s.settings,
            ...(r.settings ?? {}),
            members: r.accounts.map((a) => ({ ...a, share: Number(a.share) || 0, slot: Number(a.slot) || 0 })),
            onboarded: true,
          },
        }));

      return {
        settings: defaultSettings(),
        transactions: [],
        budgets: [],
        goals: [],
        rules: [],
        connection: null,
        session: null,
        lastActive: Date.now(),
        queue: [],
        sync: 'local',
        month: thisMonth(),
        lens: 'all',
        theme: 'system',

        setMonth: (month) => set({ month }),
        setLens: (lens) => set({ lens }),
        setTheme: (theme) => set({ theme }),
        touch: () => set({ lastActive: Date.now() }),

        /* ---------------- family & accounts ---------------- */

        createFamily: async ({ familyName, currency, admin, people, split, demo }) => {
          const all = [{ ...admin, role: 'admin' as Role, canManage: true }, ...people];
          const members: Member[] = await Promise.all(
            all.map(async (p, i) => ({
              id: uid(),
              name: p.name.trim(),
              role: p.role,
              canManage: p.role === 'member' ? p.canManage !== false : p.role === 'admin',
              share: split[i] ?? 0,
              slot: i % 8,
              createdAt: new Date().toISOString(),
              ...(await pinFields(p.pin)),
            })),
          );
          const settings: Settings = { ...defaultSettings(), householdName: familyName.trim() || 'Our family', currency, members, onboarded: true };
          set({ settings, session: { accountId: members[0].id }, lastAccountId: members[0].id, lastActive: Date.now(), connection: null, queue: [], sync: 'local' });
          if (demo) {
            set({ ...demoData(members.filter((m) => m.role !== 'viewer')), month: shiftMonth(thisMonth(), -1) });
          } else {
            set({ transactions: [], budgets: [], goals: [], rules: [] });
          }
        },

        signIn: async (accountId, pin) => {
          const { connection } = get();
          if (connection) {
            const token = await api.login(connection, accountId, pin);
            set({ session: { accountId, token }, lastAccountId: accountId, lastActive: Date.now(), syncError: undefined });
            await get().syncNow();
            return;
          }
          const m = get().settings.members.find((x) => x.id === accountId);
          if (!m) throw new Error('That person is not in this family.');
          if (!m.pinHash || !m.salt) {
            // Older data without PINs: the first PIN typed becomes this person's PIN.
            const f = await pinFields(pin);
            set((s) => ({ settings: { ...s.settings, members: s.settings.members.map((x) => (x.id === accountId ? { ...x, ...f } : x)) } }));
          } else if ((await hashPin(pin, m.salt)) !== m.pinHash) {
            throw new Error('Wrong PIN. Try again.');
          }
          set({ session: { accountId }, lastAccountId: accountId, lastActive: Date.now() });
        },

        signOut: () => {
          const { connection, session } = get();
          if (connection && session?.token) void api.logout(connection, session.token);
          set({ session: null, lastAccountId: session?.accountId });
        },

        addMember: async (p) => {
          need(perms().isAdmin, 'Only an admin can add people.');
          const members = get().settings.members;
          const slot = [0, 1, 2, 3, 4, 5, 6, 7].find((x) => !members.some((m) => m.slot === x)) ?? members.length % 8;
          const m: Member = {
            id: uid(), name: p.name.trim(), role: p.role, canManage: p.role === 'member' ? p.canManage !== false : p.role === 'admin',
            share: 0, slot, createdAt: new Date().toISOString(), ...(await pinFields(p.pin)),
          };
          const keepHash = !get().connection;
          set((s) => ({ settings: { ...s.settings, members: [...s.settings.members, keepHash ? m : publicMember(m)] } }));
          enqueue(up('Accounts', [accountRow(m)]));
        },

        updateMember: (id, patch) => {
          const p = perms();
          const self = id === p.me?.id;
          if (patch.role !== undefined || patch.canManage !== undefined) need(p.isAdmin, 'Only an admin can change roles.');
          if (patch.name !== undefined) need(p.isAdmin || self, 'You can only rename yourself.');
          const members = get().settings.members.map((m) => (m.id === id ? { ...m, ...patch } : m));
          need(members.some((m) => m.role === 'admin'), 'The family must keep at least one admin.');
          set((s) => ({ settings: { ...s.settings, members } }));
          enqueue(up('Accounts', [{ id, ...patch }]));
        },

        setShares: (shares) => {
          need(perms().canManage, 'You’re not allowed to change the family split.');
          set((s) => ({ settings: { ...s.settings, members: s.settings.members.map((m) => ({ ...m, share: shares[m.id] ?? m.share })) } }));
          enqueue(up('Accounts', Object.entries(shares).map(([id, share]) => ({ id, share }))));
        },

        setPin: async (id, pin) => {
          const p = perms();
          need(p.isAdmin || id === p.me?.id, 'Only an admin can reset someone else’s PIN.');
          const f = await pinFields(pin);
          if (!get().connection) set((s) => ({ settings: { ...s.settings, members: s.settings.members.map((m) => (m.id === id ? { ...m, ...f } : m)) } }));
          enqueue(up('Accounts', [{ id, ...f }]));
        },

        removeMember: (id) => {
          need(perms().isAdmin, 'Only an admin can remove people.');
          const s = get();
          need(!s.transactions.some((t) => t.paidBy === id || t.owner === id), 'This person has transactions. Move or delete those first.');
          const rest = s.settings.members.filter((m) => m.id !== id);
          need(rest.some((m) => m.role === 'admin'), 'The family must keep at least one admin.');
          const gone = s.settings.members.find((m) => m.id === id)?.share ?? 0;
          const firstPayer = rest.find((m) => m.role !== 'viewer') ?? rest[0];
          const members = rest.map((m) => (m.id === firstPayer.id ? { ...m, share: m.share + gone } : m));
          set({ settings: { ...s.settings, members } });
          enqueue(del('Accounts', [id]));
          if (gone) enqueue(up('Accounts', [{ id: firstPayer.id, share: firstPayer.share + gone }]));
        },

        /* ---------------- money ---------------- */

        addTxns: (t) => {
          need(perms().canWrite, 'Viewers can’t add transactions.');
          set((s) => ({ transactions: [...s.transactions, ...t] }));
          enqueue(up('Transactions', t));
        },
        updateTxn: (t) => {
          need(perms().canWrite, 'Viewers can’t edit transactions.');
          set((s) => ({ transactions: s.transactions.map((x) => (x.id === t.id ? t : x)) }));
          enqueue(up('Transactions', [t]));
        },
        deleteTxns: (ids) => {
          need(perms().canWrite, 'Viewers can’t delete transactions.');
          const gone = new Set(ids);
          set((s) => ({ transactions: s.transactions.filter((x) => !gone.has(x.id)) }));
          enqueue(del('Transactions', ids));
        },
        bulkDelete: async (ids, pin) => {
          const p = perms();
          need(p.canWrite, 'Viewers can’t delete transactions.');
          const { connection, session } = get();
          let confirm: string | undefined;
          if (connection && session?.token) {
            confirm = await api.confirmPin(connection, session.token, pin); // the sheet checks the PIN (and counts wrong tries)
          } else {
            const m = p.me!;
            if (!m.salt || (await hashPin(pin, m.salt)) !== m.pinHash) throw new Error('Wrong PIN. Try again.');
          }
          const gone = new Set(ids);
          set((s) => ({ transactions: s.transactions.filter((x) => !gone.has(x.id)) }));
          enqueue({ op: 'delete', table: 'Transactions', ids, confirm });
        },
        upsertBudgets: (b) => {
          need(perms().canWrite, 'Viewers can’t change budgets.');
          set((s) => ({ budgets: upsertById(s.budgets, b) }));
          enqueue(up('Budgets', b));
        },
        deleteBudgets: (ids) => {
          need(perms().canWrite, 'Viewers can’t change budgets.');
          set((s) => ({ budgets: s.budgets.filter((x) => !ids.includes(x.id)) }));
          enqueue(del('Budgets', ids));
        },
        upsertGoal: (g) => {
          need(perms().canWrite, 'Viewers can’t change goals.');
          set((s) => ({ goals: upsertById(s.goals, [g]) }));
          enqueue(up('Goals', [g]));
        },
        deleteGoal: (id) => {
          need(perms().canWrite, 'Viewers can’t change goals.');
          set((s) => ({ goals: s.goals.filter((x) => x.id !== id) }));
          enqueue(del('Goals', [id]));
        },
        addRules: (r) => {
          if (!perms().canWrite) return;
          set((s) => {
            const matches = new Set(r.map((x) => x.match));
            const dropped = s.rules.filter((x) => matches.has(x.match)).map((x) => x.id);
            if (dropped.length) enqueue(del('Rules', dropped));
            return { rules: [...s.rules.filter((x) => !matches.has(x.match)), ...r] };
          });
          enqueue(up('Rules', r));
        },
        deleteRule: (id) => {
          need(perms().canWrite, 'Viewers can’t change this.');
          set((s) => ({ rules: s.rules.filter((x) => x.id !== id) }));
          enqueue(del('Rules', [id]));
        },
        updateSettings: (patch) => {
          need(perms().canManage, 'You’re not allowed to change family settings.');
          set((s) => ({ settings: { ...s.settings, ...patch } }));
          enqueue({ op: 'settings', value: settingsForSheet(get().settings) });
        },

        replaceAll: (d) =>
          set((s) => ({ transactions: d.transactions, budgets: d.budgets, goals: d.goals, rules: d.rules, settings: d.settings ?? s.settings })),

        eraseDevice: () => {
          localStorage.removeItem('hearth-v1');
          location.hash = '#/';
          location.reload();
        },

        /* ---------------- Google Sheet ---------------- */

        connect: async (c) => {
          need(perms().isAdmin, 'Only an admin can connect the family to a Google Sheet.');
          set({ sync: 'syncing', syncError: undefined });
          try {
            const { accounts } = await api.listAccounts(c);
            if (accounts.length) {
              set({ sync: get().connection ? 'idle' : 'local' });
              return 'has-family';
            }
            const s = get();
            const token = await api.bootstrap(c, s.session!.accountId, {
              accounts: s.settings.members.map(accountRow),
              settings: settingsForSheet(s.settings),
              Transactions: s.transactions,
              Budgets: s.budgets,
              Goals: s.goals,
              Rules: s.rules,
            });
            // From now on PIN hashes live only in the sheet.
            set((st) => ({
              connection: c,
              session: { accountId: st.session!.accountId, token },
              settings: { ...st.settings, members: st.settings.members.map(publicMember) },
              queue: [],
              sync: 'idle',
              lastSync: new Date().toISOString(),
            }));
            return 'connected';
          } catch (e) {
            set({ sync: get().connection ? 'error' : 'local', syncError: (e as Error).message });
            throw e;
          }
        },

        /** A new device joining an existing family: keep the link, then the person picks themselves and enters a PIN. */
        joinFamily: (c) =>
          set({
            connection: c,
            session: null,
            queue: [],
            sync: 'idle',
            transactions: [],
            budgets: [],
            goals: [],
            rules: [],
            settings: { ...defaultSettings(), members: [], onboarded: true },
          }),

        disconnect: () => {
          need(perms().isAdmin, 'Only an admin can disconnect the sheet.');
          // Keep working locally; people will need to set their PIN again on this device at next sign-in.
          set({ connection: null, queue: [], sync: 'local', session: { accountId: get().session!.accountId } });
        },

        syncNow: async () => {
          const { connection, session } = get();
          if (!connection || !session?.token) return;
          await flush();
          if (get().queue.length || !get().session) return; // still failing; keep local changes
          set({ sync: 'syncing' });
          try {
            applyRemote(await api.pull(connection, get().session!.token!));
            set({ sync: 'idle', syncError: undefined, lastSync: new Date().toISOString() });
          } catch (e) {
            if (!sessionEnded(e)) set({ sync: 'error', syncError: (e as Error).message });
          }
        },
      };
    },
    {
      name: 'hearth-v1',
      version: 2,
      migrate: (state, from) => {
        const s = state as State;
        if (from < 2 && s?.settings?.members) {
          s.settings.members = s.settings.members.map((m, i) => ({ ...m, role: m.role ?? (i === 0 ? 'admin' : 'member'), canManage: m.canManage ?? true }));
        }
        return s as never;
      },
      partialize: (s) => ({
        settings: s.settings,
        transactions: s.transactions,
        budgets: s.budgets,
        goals: s.goals,
        rules: s.rules,
        connection: s.connection,
        session: s.session,
        lastAccountId: s.lastAccountId,
        lastActive: s.lastActive,
        queue: s.queue,
        lastSync: s.lastSync,
        theme: s.theme,
        lens: s.lens,
      }),
      onRehydrateStorage: () => (s) => {
        // Auto-lock: after a while away, ask for the PIN again.
        if (s?.session && Date.now() - (s.lastActive ?? 0) > AUTO_LOCK_MS) {
          const c = s.connection, tok = s.session.token;
          if (c && tok) void api.logout(c, tok);
          const lastAccountId = s.session.accountId;
          queueMicrotask(() => useStore.setState({ session: null, lastAccountId }));
        }
      },
    },
  ),
);

/** Small selector helpers */
export const useMembers = () => useStore((s) => s.settings.members);
export const useCats = () => useStore((s) => s.settings.categories);
export const usePerms = () => {
  const members = useStore((s) => s.settings.members);
  const id = useStore((s) => s.session?.accountId);
  return permsFor(members.find((m) => m.id === id));
};
