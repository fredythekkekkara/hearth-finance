import { addMonths, format, parseISO } from 'date-fns';

export const uid = () =>
  (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 12);

export const monthKey = (d: string | Date) =>
  typeof d === 'string' ? d.slice(0, 7) : format(d, 'yyyy-MM');

export const thisMonth = () => monthKey(new Date());

export const shiftMonth = (m: string, n: number) => monthKey(addMonths(parseISO(m + '-01'), n));

export const monthLabel = (m: string, long = false) =>
  format(parseISO(m + '-01'), long ? 'MMMM yyyy' : 'MMM yy');

export const lastMonths = (end: string, n: number) =>
  Array.from({ length: n }, (_, i) => shiftMonth(end, i - n + 1));

export const daysInMonth = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo, 0).getDate();
};

let fmtCache: { key: string; f: Intl.NumberFormat; c: Intl.NumberFormat; w: Intl.NumberFormat } | null = null;
function formatters(currency: string, locale: string) {
  const key = currency + locale;
  if (fmtCache?.key !== key) {
    let f: Intl.NumberFormat, c: Intl.NumberFormat, w: Intl.NumberFormat;
    try {
      f = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2, minimumFractionDigits: 2 });
      w = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 });
      c = new Intl.NumberFormat(locale, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 });
    } catch {
      f = new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR' });
      c = f;
      w = f;
    }
    fmtCache = { key, f, c, w };
  }
  return fmtCache;
}
export const money = (v: number, currency: string, locale: string, compact = false) => {
  const { f, c, w } = formatters(currency, locale);
  const r = Math.round(v * 100) / 100;
  if (compact && Math.abs(r) >= 10000) return c.format(r);
  return (Number.isInteger(r) ? w : f).format(r);
};

export const pct = (v: number, digits = 0) => `${(v * 100).toFixed(digits)}%`;

export const sum = <T,>(arr: T[], f: (t: T) => number) => arr.reduce((a, t) => a + f(t), 0);

export function groupBy<T, K extends string>(arr: T[], f: (t: T) => K): Record<K, T[]> {
  const out = {} as Record<K, T[]>;
  for (const t of arr) (out[f(t)] ||= []).push(t);
  return out;
}

export const normalise = (s: string) =>
  s
    .toLowerCase()
    .replace(/\d{4,}/g, ' ')
    .replace(/[*#]+/g, ' ')
    .replace(/\b(pos|card|visa|mastercard|debit|purchase|payment|contactless|ref|txn|upi|imps|neft|dd|so)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** A short, readable merchant key used for learned rules. */
export const merchantKey = (desc: string) => normalise(desc).split(' ').slice(0, 3).join(' ');
