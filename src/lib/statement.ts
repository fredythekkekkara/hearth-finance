import Papa from 'papaparse';

export type Grid = string[][];

export interface Mapping {
  header: number; // row index of the header
  date: number;
  description: number;
  amount: number; // -1 if using debit/credit
  debit: number;
  credit: number;
  dateOrder: 'DMY' | 'MDY' | 'YMD';
  /** Some banks show spending as positive numbers; flip so spending is negative. */
  invert: boolean;
}

export interface ParsedLine {
  date: string;
  description: string;
  signed: number; // negative = money out
}

export async function readFile(file: File): Promise<Grid> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return readPdf(file);
  if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    return (XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }) as unknown[][]).map((r) =>
      r.map((c) => String(c ?? '').trim()),
    );
  }
  const text = await file.text();
  const res = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true });
  return res.data.map((r) => r.map((c) => (c ?? '').trim()));
}

/**
 * PDF statements have no columns, only positioned text. We rebuild lines by y-position
 * and keep the ones that start with a date and carry an amount. Works for most text PDFs;
 * scanned (image) PDFs are not supported.
 */
async function readPdf(file: File): Promise<Grid> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const rows = new Map<number, { x: number; s: string }[]>();
    for (const it of content.items as { str: string; transform: number[] }[]) {
      if (!it.str?.trim()) continue;
      const y = Math.round(it.transform[5] / 3) * 3;
      (rows.get(y) ?? rows.set(y, []).get(y)!).push({ x: it.transform[4], s: it.str.trim() });
    }
    [...rows.entries()]
      .sort((a, b) => b[0] - a[0])
      .forEach(([, items]) => lines.push(items.sort((a, b) => a.x - b.x).map((i) => i.s).join('  ')));
  }
  const dateRe = /^(\d{1,2}[\/.\- ](\d{1,2}|[A-Za-z]{3})[\/.\- ]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2} [A-Za-z]{3})\b/;
  const amtRe = /-?\(?[£€$₹]?\s?\d{1,3}(?:[,\s]\d{3})*(?:\.\d{2})\)?(?:\s?(?:CR|DR|Cr|Dr))?/g;
  const grid: Grid = [['Date', 'Description', 'Amount']];
  for (const l of lines) {
    const dm = l.match(dateRe);
    if (!dm) continue;
    const rest = l.slice(dm[0].length).trim();
    const amts = rest.match(amtRe);
    if (!amts?.length) continue;
    // With a running balance column the last number is the balance; take the one before it.
    const raw = amts.length >= 2 ? amts[amts.length - 2] : amts[0];
    let desc = rest;
    for (const a of amts) desc = desc.replace(a, '');
    let v = raw.replace(/[£€$₹\s,()]/g, '');
    const credit = /CR$/i.test(v) || /^\+/.test(v);
    v = v.replace(/(CR|DR)$/i, '');
    const n = Number(v);
    // PDFs rarely sign their amounts: assume money out unless marked CR/+; each line can be flipped in review.
    grid.push([dm[0], desc.trim(), String(credit ? Math.abs(n) : -Math.abs(n))]);
  }
  return grid;
}

const H = {
  date: /^(transaction |posting |value |booking )?date|^posted|^datum|^fecha/i,
  description: /desc|narrative|details|particulars|merchant|payee|memo|reference|transaction$|^name|remarks/i,
  amount: /^amount|^value$|^betrag|^importe|amount \(/i,
  debit: /debit|withdraw|paid out|money out|^out$|dr\b/i,
  credit: /credit|deposit|paid in|money in|^in$|cr\b/i,
};

export function guessMapping(grid: Grid): Mapping {
  let header = 0;
  for (let i = 0; i < Math.min(grid.length, 25); i++) {
    const r = grid[i].join('|');
    if (H.date.test(r.split('|').find((c) => H.date.test(c)) ?? '') && grid[i].some((c) => H.description.test(c) || H.amount.test(c) || H.debit.test(c))) {
      header = i;
      break;
    }
  }
  const cols = grid[header] ?? [];
  const find = (re: RegExp, not: number[] = []) => cols.findIndex((c, i) => !not.includes(i) && re.test(c));
  const date = Math.max(0, find(H.date));
  const amount = find(H.amount, [date]);
  const debit = amount >= 0 ? -1 : find(H.debit, [date]);
  const credit = amount >= 0 ? -1 : find(H.credit, [date, debit]);
  let description = find(H.description, [date, amount, debit, credit]);
  if (description < 0) {
    // the column with the longest text
    const sample = grid.slice(header + 1, header + 20);
    let best = -1, len = 0;
    cols.forEach((_, i) => {
      if ([date, amount, debit, credit].includes(i)) return;
      const l = sample.reduce((a, r) => a + (r[i]?.length ?? 0), 0);
      if (l > len) (len = l), (best = i);
    });
    description = best;
  }
  const m: Mapping = { header, date, description, amount: amount >= 0 ? amount : debit < 0 ? 1 : -1, debit, credit, dateOrder: guessDateOrder(grid.slice(header + 1).map((r) => r[date] ?? '')), invert: false };
  // If every amount is positive in a single amount column, spending is probably shown positive.
  if (m.amount >= 0) {
    const vals = grid.slice(header + 1).map((r) => parseAmount(r[m.amount])).filter((v) => v !== null) as number[];
    if (vals.length > 3 && vals.every((v) => v >= 0)) m.invert = true;
  }
  return m;
}

function guessDateOrder(samples: string[]): Mapping['dateOrder'] {
  let dmy = 0, mdy = 0;
  for (const s of samples) {
    if (/^\d{4}-/.test(s)) return 'YMD';
    const p = s.split(/[\/.\- ]/).map(Number);
    if (p[0] > 12) dmy++;
    if (p[1] > 12) mdy++;
  }
  return mdy > dmy ? 'MDY' : 'DMY';
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parseDate(s: string, order: Mapping['dateOrder']): string | null {
  if (!s) return null;
  s = s.trim();
  let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\s\-\/.]([A-Za-z]{3})[a-z]*[\s\-\/.,]*(\d{2,4})?/);
  if (m) {
    const mo = MONTHS.indexOf(m[2].toLowerCase()) + 1;
    const y = m[3] ? +m[3] : new Date().getFullYear();
    return mo ? iso(y < 100 ? 2000 + y : y, mo, +m[1]) : null;
  }
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/);
  if (m) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    return order === 'MDY' ? iso(y, +m[1], +m[2]) : iso(y, +m[2], +m[1]);
  }
  // Excel serial
  if (/^\d{5}$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + +s * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return null;
}
const iso = (y: number, m: number, d: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;

export function parseAmount(s: string | undefined): number | null {
  if (s == null) return null;
  let t = String(s).trim();
  if (!t) return null;
  const neg = /^\(.*\)$/.test(t) || /^-/.test(t) || /-$/.test(t) || /\bDR\b/i.test(t);
  t = t.replace(/[^\d.,]/g, '');
  if (!t) return null;
  // 1.234,56 (EU) vs 1,234.56
  if (/,\d{1,2}$/.test(t) && !/\.\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(/,/g, '');
  const v = Number(t);
  if (Number.isNaN(v)) return null;
  return neg ? -v : v;
}

export function applyMapping(grid: Grid, m: Mapping): ParsedLine[] {
  const out: ParsedLine[] = [];
  for (const r of grid.slice(m.header + 1)) {
    const date = parseDate(r[m.date], m.dateOrder);
    if (!date) continue;
    let signed: number | null;
    if (m.amount >= 0) {
      signed = parseAmount(r[m.amount]);
      if (signed !== null && m.invert) signed = -signed;
    } else {
      const d = parseAmount(r[m.debit]);
      const c = parseAmount(r[m.credit]);
      signed = c ? Math.abs(c) : d ? -Math.abs(d) : null;
    }
    if (signed === null || signed === 0) continue;
    out.push({ date, description: (r[m.description] ?? '').replace(/\s+/g, ' ').trim() || '(no description)', signed });
  }
  return out;
}
