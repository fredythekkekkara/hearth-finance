import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes, useLocation } from 'react-router-dom';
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
import { useStore } from './store/store';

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

function App() {
  useTheme();
  const onboarded = useStore((s) => s.settings.onboarded);
  const connection = useStore((s) => s.connection);
  const syncNow = useStore((s) => s.syncNow);
  const loc = useLocation();

  // Pull fresh numbers from the sheet on open and whenever the app comes back to the foreground.
  useEffect(() => {
    if (!connection) return;
    void syncNow();
    const onVis = () => document.visibilityState === 'visible' && void syncNow();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [connection, syncNow]);

  if (!onboarded && !loc.search.includes('connect=')) return <Onboarding />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Overview />} />
        <Route path="activity" element={<Activity />} />
        <Route path="import" element={<Import />} />
        <Route path="budget" element={<Budget />} />
        <Route path="share" element={<FairShare />} />
        <Route path="savings" element={<Savings />} />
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
