import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Cloud, CloudOff, LayoutDashboard, Loader2, LogOut, PiggyBank, ReceiptText, Scale, Settings as Cog, Target, Upload, Users } from 'lucide-react';
import { Avatar } from './Avatar';
import { roleName } from '../lib/auth';
import { usePerms } from '../store/store';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { useStore } from '../store/store';
import { monthLabel, shiftMonth, thisMonth } from '../lib/util';

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/activity', label: 'Activity', icon: ReceiptText },
  { to: '/import', label: 'Import', icon: Upload },
  { to: '/budget', label: 'Budget', icon: Target },
  { to: '/share', label: 'Fair share', short: 'Share', icon: Scale },
  { to: '/savings', label: 'Savings', icon: PiggyBank },
];

export function MonthStepper() {
  const month = useStore((s) => s.month);
  const setMonth = useStore((s) => s.setMonth);
  const atNow = month >= thisMonth();
  return (
    <div className="flex items-center gap-1 rounded-full bg-surface-2 p-1">
      <button className="grid h-8 w-8 place-items-center rounded-full hover:bg-surface" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">
        <ChevronLeft size={16} />
      </button>
      <div className="relative w-[124px] overflow-hidden whitespace-nowrap text-center text-sm font-semibold">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={month} className="block" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }} transition={{ duration: 0.2 }}>
            {monthLabel(month, true)}
          </motion.span>
        </AnimatePresence>
      </div>
      <button className="grid h-8 w-8 place-items-center rounded-full hover:bg-surface disabled:opacity-30" disabled={atNow} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

function SyncBadge() {
  const { sync, connection, syncError, syncNow, queue } = useStore();
  if (!connection)
    return (
      <NavLink to="/settings" className="chip hover:text-ink" title="Data is saved on this device only. Connect a Google Sheet to share it.">
        <CloudOff size={14} /> <span className="hidden sm:inline">This device only</span>
      </NavLink>
    );
  return (
    <button className={clsx('chip', sync === 'error' && 'text-bad')} onClick={() => void syncNow()} title={syncError ?? 'Synced with your Google Sheet. Tap to refresh.'}>
      {sync === 'syncing' ? <Loader2 size={14} className="animate-spin" /> : sync === 'error' ? <CloudOff size={14} /> : <Cloud size={14} />}
      <span className="hidden sm:inline">{sync === 'syncing' ? 'Syncing' : sync === 'error' ? `Not synced${queue.length ? ` (${queue.length})` : ''}` : 'Synced'}</span>
    </button>
  );
}

export default function Layout() {
  const loc = useLocation();
  const name = useStore((s) => s.settings.householdName);
  return (
    <div className="min-h-full lg:grid lg:grid-cols-[232px_1fr]">
      {/* Sidebar (laptop) */}
      <aside className="sticky top-0 hidden h-dvh flex-col bg-pine px-4 py-6 text-on-pine lg:flex dark:bg-surface dark:text-ink">
        <div className="mb-8 flex items-center gap-2.5 px-2">
          <img src="./icon.svg" alt="" className="h-8 w-8 rounded-lg ring-1 ring-white/20" />
          <div>
            <div className="display text-lg font-bold leading-none">Hearth</div>
            <div className="mt-1 text-xs opacity-70">{name}</div>
          </div>
        </div>
        <nav className="flex flex-col gap-1">
          {[...NAV, { to: '/family', label: 'Family', icon: Users }, { to: '/settings', label: 'Settings', icon: Cog }].map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className="relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium">
              {({ isActive }) => (
                <>
                  {isActive && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-xl bg-white/12 dark:bg-surface-2" transition={{ type: 'spring', bounce: 0.2, duration: 0.4 }} />}
                  <n.icon size={18} className={clsx('relative', isActive ? 'opacity-100' : 'opacity-70')} />
                  <span className={clsx('relative', !isActive && 'opacity-80')}>{n.label}</span>
                  {isActive && <span className="relative ml-auto h-1.5 w-1.5 rounded-full bg-brass" />}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <MeCard />
      </aside>

      <div className="min-w-0 pb-24 lg:pb-10">
        <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 backdrop-blur-md" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
            <div className="flex items-center gap-2 lg:hidden">
              <img src="./icon.svg" alt="" className="h-7 w-7 rounded-lg" />
              <span className="display hidden text-lg font-bold sm:inline">Hearth</span>
            </div>
            <MonthStepper />
            <div className="flex items-center gap-2">
              <SyncBadge />
              <NavLink to="/settings" className="btn btn-ghost btn-icon btn-sm lg:hidden" aria-label="Settings">
                <Cog size={16} />
              </NavLink>
              <MeButton />
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 pt-5 sm:px-6">
          <motion.div key={loc.pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
            <Outlet />
          </motion.div>
        </main>
      </div>

      {/* Bottom bar (phone / tablet) */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-md lg:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="mx-auto grid max-w-xl grid-cols-6">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className="relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium">
              {({ isActive }) => (
                <>
                  {isActive && <motion.span layoutId="tab-active" className="absolute top-0 h-[3px] w-8 rounded-b-full bg-brass" />}
                  <n.icon size={20} className={isActive ? 'text-pine' : 'text-ink-3'} />
                  <span className={isActive ? 'text-ink' : 'text-ink-3'}>{n.short ?? n.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[28px] font-bold leading-tight sm:text-[34px]">{title}</h1>
        {sub && <p className="mt-1 max-w-xl text-[14px] text-ink-2">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function LensSwitch() {
  const { lens, setLens } = useStore();
  const members = useStore((s) => s.settings.members);
  return (
    <div className="scroll-x max-w-full">
      <div className="seg">
        {[{ id: 'all', name: 'Everyone' }, { id: 'shared', name: 'Shared pool' }, ...members].map((m) => (
          <button key={m.id} aria-pressed={lens === m.id} onClick={() => setLens(m.id)}>
            {lens === m.id && <motion.span layoutId="lens" className="absolute inset-0 rounded-full bg-surface shadow-sm" transition={{ type: 'spring', bounce: 0.2, duration: 0.4 }} />}
            <span className="relative">{m.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function MeCard() {
  const { me } = usePerms();
  const signOut = useStore((s) => s.signOut);
  if (!me) return null;
  return (
    <div className="mt-auto flex items-center gap-3 rounded-2xl bg-white/8 p-3 dark:bg-surface-2">
      <NavLink to="/family" className="flex min-w-0 flex-1 items-center gap-3" title="Family">
        <Avatar name={me.name} slot={me.slot} size={36} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{me.name}</span>
          <span className="block text-xs opacity-70">{roleName(me.role)}</span>
        </span>
      </NavLink>
      <button onClick={signOut} className="grid h-8 w-8 place-items-center rounded-full opacity-70 hover:bg-white/10 hover:opacity-100" aria-label="Sign out" title="Sign out">
        <LogOut size={16} />
      </button>
    </div>
  );
}

function MeButton() {
  const { me } = usePerms();
  if (!me) return null;
  return (
    <NavLink to="/family" className="lg:hidden" aria-label={`Family — signed in as ${me.name}`}>
      <Avatar name={me.name} slot={me.slot} size={32} />
    </NavLink>
  );
}

/** Shown on pages a viewer can look at but not change. */
export function ReadOnlyNote() {
  const { canWrite } = usePerms();
  if (canWrite) return null;
  return <p className="mb-4 rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">You’re a viewer, so you can see everything here but not change it.</p>;
}
