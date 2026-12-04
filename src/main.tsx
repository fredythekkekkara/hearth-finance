import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import './index.css';
import Layout from './components/Layout';
import Overview from './pages/Overview';
import Activity from './pages/Activity';
import Import from './pages/Import';
import Budget from './pages/Budget';
import FairShare from './pages/FairShare';
import Savings from './pages/Savings';
import Settings from './pages/Settings';
import Onboarding from './pages/Onboarding';
import SignIn from './pages/SignIn';
import Family from './pages/Family';
import { parseInvite } from './lib/api';
import { AUTO_LOCK_MS, useStore } from './store/store';

function useTheme() {
  const theme = useStore((s) => s.theme);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0d1715' : '#123f39');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

/** #/join?c=… — an invite link opened on a new device. */
function JoinLink() {
  const { connection, settings, joinFamily } = useStore();
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => {
    const c = parseInvite(loc.search);
    if (!c) return nav('/', { replace: true });
    const sameFamily = connection?.url === c.url;
    if (!sameFamily && settings.onboarded && !confirm('This device already has a family. Switch to the family in this invite link? (A family that isn’t connected to a sheet will be removed from this device.)')) return nav('/', { replace: true });
    if (!sameFamily) joinFamily(c);
    nav('/', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/** Sign out after a while without use, so shared devices ask for a PIN again. */
function useAutoLock() {
  const signedIn = useStore((s) => !!s.session);
  useEffect(() => {
    if (!signedIn) return;
    let last = 0;
    const touch = () => {
      const now = Date.now();
      if (now - last > 30_000) { last = now; useStore.getState().touch(); }
    };
    const check = () => {
      const s = useStore.getState();
      if (s.session && Date.now() - s.lastActive > AUTO_LOCK_MS) s.signOut();
    };
    const events = ['pointerdown', 'keydown', 'scroll', 'visibilitychange'] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const onVis = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVis);
    const t = setInterval(check, 30_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(t);
    };
  }, [signedIn]);
}

function App() {
  useTheme();
  useAutoLock();
  const onboarded = useStore((s) => s.settings.onboarded);
  const session = useStore((s) => s.session);
  const signedIn = useStore((s) => !!s.session && s.settings.members.some((m) => m.id === s.session!.accountId));
  const connection = useStore((s) => s.connection);
  const syncNow = useStore((s) => s.syncNow);
  const loc = useLocation();

  // Pull fresh numbers from the sheet on sign-in and whenever the app comes back to the foreground.
  useEffect(() => {
    if (!connection || !session?.token) return;
    void syncNow();
    const onVis = () => document.visibilityState === 'visible' && void syncNow();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [connection, session?.token, syncNow]);

  if (loc.pathname === '/join') return <JoinLink />;
  if (!onboarded) return <Onboarding />;
  if (!signedIn) return <SignIn />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Overview />} />
        <Route path="activity" element={<Activity />} />
        <Route path="import" element={<Import />} />
        <Route path="budget" element={<Budget />} />
        <Route path="share" element={<FairShare />} />
        <Route path="savings" element={<Savings />} />
        <Route path="family" element={<Family />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Overview />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <HashRouter>
        <App />
      </HashRouter>
    </MotionConfig>
  </StrictMode>,
);
