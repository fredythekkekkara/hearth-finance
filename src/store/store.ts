import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { pull, push, type Op, type Table } from '../lib/api';
import { defaultSettings } from '../lib/defaults';
import type { Budget, Connection, Goal, Rule, Settings, Txn } from '../lib/types';
import { thisMonth } from '../lib/util';

type SyncState = 'local' | 'idle' | 'syncing' | 'error';

interface State {
  settings: Settings;
  transactions: Txn[];
  budgets: Budget[];
  goals: Goal[];
  rules: Rule[];
  connection: Connection | null;
  queue: Op[];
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

  addTxns: (t: Txn[]) => void;
  updateTxn: (t: Txn) => void;
  deleteTxns: (ids: string[]) => void;
  upsertBudgets: (b: Budget[]) => void;
  deleteBudgets: (ids: string[]) => void;
  upsertGoal: (g: Goal) => void;
  deleteGoal: (id: string) => void;
  addRules: (r: Rule[]) => void;
  deleteRule: (id: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;

  connect: (c: Connection | null) => Promise<void>;
  syncNow: () => Promise<void>;
  replaceAll: (d: Pick<State, 'transactions' | 'budgets' | 'goals' | 'rules'> & { settings?: Settings }) => void;
}

const upsertById = <T extends { id: string }>(list: T[], items: T[]) => {
  const map = new Map(list.map((x) => [x.id, x]));
  for (const i of items) map.set(i.id, i);
  return [...map.values()];
};

let flushTimer: ReturnType<typeof setTimeout> | undefined;

export const useStore = create<State>()(
  persist(
    (set, get) => {
      const enqueue = (...ops: Op[]) => {
        if (!get().connection) return;
        set((s) => ({ queue: [...s.queue, ...ops] }));
        clearTimeout(flushTimer);
        flushTimer = setTimeout(() => void flush(), 700);
      };
      const up = (table: Table, rows: object[]): Op => ({ op: 'upsert', table, rows });
      const del = (table: Table, ids: string[]): Op => ({ op: 'delete', table, ids });

      const flush = async () => {
        const { connection, queue } = get();
        if (!connection || !queue.length) return;
        set({ sync: 'syncing' });
        try {
          await push(connection, queue);
          set((s) => ({ queue: s.queue.slice(queue.length), sync: 'idle', syncError: undefined, lastSync: new Date().toISOString() }));
        } catch (e) {
          set({ sync: 'error', syncError: (e as Error).message });
        }
      };

      return {
        settings: defaultSettings(),
        transactions: [],
        budgets: [],
        goals: [],
        rules: [],
        connection: null,
        queue: [],
        sync: 'local',
        month: thisMonth(),
        lens: 'all',
        theme: 'system',

        setMonth: (month) => set({ month }),
        setLens: (lens) => set({ lens }),
        setTheme: (theme) => set({ theme }),

        addTxns: (t) => {
          set((s) => ({ transactions: [...s.transactions, ...t] }));
          enqueue(up('Transactions', t));
        },
        updateTxn: (t) => {
          set((s) => ({ transactions: s.transactions.map((x) => (x.id === t.id ? t : x)) }));
          enqueue(up('Transactions', [t]));
        },
        deleteTxns: (ids) => {
          const del_ = new Set(ids);
          set((s) => ({ transactions: s.transactions.filter((x) => !del_.has(x.id)) }));
          enqueue(del('Transactions', ids));
        },
        upsertBudgets: (b) => {
          set((s) => ({ budgets: upsertById(s.budgets, b) }));
          enqueue(up('Budgets', b));
        },
        deleteBudgets: (ids) => {
          set((s) => ({ budgets: s.budgets.filter((x) => !ids.includes(x.id)) }));
          enqueue(del('Budgets', ids));
        },
        upsertGoal: (g) => {
          set((s) => ({ goals: upsertById(s.goals, [g]) }));
          enqueue(up('Goals', [g]));
        },
        deleteGoal: (id) => {
          set((s) => ({ goals: s.goals.filter((x) => x.id !== id) }));
          enqueue(del('Goals', [id]));
        },
        addRules: (r) => {
          // one rule per merchant: newer confirmation replaces the older one
          set((s) => {
            const matches = new Set(r.map((x) => x.match));
            const dropped = s.rules.filter((x) => matches.has(x.match)).map((x) => x.id);
            if (dropped.length) enqueue(del('Rules', dropped));
            return { rules: [...s.rules.filter((x) => !matches.has(x.match)), ...r] };
          });
          enqueue(up('Rules', r));
        },
        deleteRule: (id) => {
          set((s) => ({ rules: s.rules.filter((x) => x.id !== id) }));
          enqueue(del('Rules', [id]));
        },
        updateSettings: (patch) => {
          set((s) => ({ settings: { ...s.settings, ...patch } }));
          enqueue({ op: 'settings', value: get().settings });
        },

        replaceAll: (d) =>
          set((s) => ({
            transactions: d.transactions,
            budgets: d.budgets,
            goals: d.goals,
            rules: d.rules,
            settings: d.settings ?? s.settings,
          })),

        connect: async (c) => {
          if (!c) {
            set({ connection: null, sync: 'local', queue: [] });
            return;
          }
          set({ sync: 'syncing', syncError: undefined });
          try {
            const remote = await pull(c);
            const s = get();
            const remoteEmpty = !remote.transactions.length && !remote.budgets.length && !remote.goals.length && !remote.settings;
            if (remoteEmpty) {
              // First device to connect seeds the sheet with what's already here.
              await push(c, [
                { op: 'settings', value: s.settings },
                up('Transactions', s.transactions),
                up('Budgets', s.budgets),
                up('Goals', s.goals),
                up('Rules', s.rules),
              ]);
            } else {
              get().replaceAll({
                transactions: remote.transactions,
                budgets: remote.budgets,
                goals: remote.goals,
                rules: remote.rules,
                settings: remote.settings ? { ...s.settings, ...remote.settings, onboarded: true } as Settings : undefined,
              });
            }
            set({ connection: c, sync: 'idle', queue: [], lastSync: new Date().toISOString() });
          } catch (e) {
            set({ sync: 'error', syncError: (e as Error).message });
            throw e;
          }
        },

        syncNow: async () => {
          const c = get().connection;
          if (!c) return;
          await flush();
          if (get().queue.length) return; // still failing; keep local changes
          set({ sync: 'syncing' });
          try {
            const remote = await pull(c);
            get().replaceAll({
              transactions: remote.transactions,
              budgets: remote.budgets,
              goals: remote.goals,
              rules: remote.rules,
              settings: remote.settings ? ({ ...get().settings, ...remote.settings } as Settings) : undefined,
            });
            set({ sync: 'idle', syncError: undefined, lastSync: new Date().toISOString() });
          } catch (e) {
            set({ sync: 'error', syncError: (e as Error).message });
          }
        },
      };
    },
    {
      name: 'hearth-v1',
      partialize: (s) => ({
        settings: s.settings,
        transactions: s.transactions,
        budgets: s.budgets,
        goals: s.goals,
        rules: s.rules,
        connection: s.connection,
        queue: s.queue,
        lastSync: s.lastSync,
        theme: s.theme,
        lens: s.lens,
      }),
    },
  ),
);

/** Small selector helpers */
export const useMembers = () => useStore((s) => s.settings.members);
export const useCats = () => useStore((s) => s.settings.categories);
