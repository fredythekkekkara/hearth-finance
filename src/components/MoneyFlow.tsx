import { motion, useReducedMotion } from 'motion/react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Category, Member, Txn } from '../lib/types';
import { attributePool } from '../lib/finance';
import { seriesVar } from '../lib/palette';
import { useMoney } from './ui';

interface Node { id: string; label: string; value: number; color: string; sub?: string }
interface Link { from: string; to: string; value: number }

/**
 * Money flow: each person's money (left) into where it went (right).
 * A hand-rolled sankey so the reveal and hover can be choreographed.
 */
export function MoneyFlow({ txns, members, cats }: { txns: Txn[]; members: Member[]; cats: Category[] }) {
  const fmt = useMoney();
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(320);
  const [hover, setHover] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);

  const { left, right, links } = useMemo(() => {
    const catDiv = new Map(cats.map((c) => [c.id, c.division]));
    const L: Link[] = [];
    const add = (from: string, to: string, v: number) => {
      if (v <= 0.5) return;
      const l = L.find((x) => x.from === from && x.to === to);
      if (l) l.value += v;
      else L.push({ from, to, value: v });
    };
    const incomeBy: Record<string, number> = {};
    for (const t of attributePool(txns, members)) {
      if (t.kind === 'income') incomeBy[t.paidBy] = (incomeBy[t.paidBy] ?? 0) + t.amount;
      if (t.kind !== 'expense' && t.kind !== 'saving') continue;
      const d = catDiv.get(t.categoryId);
      const to = t.kind === 'saving' || d === 'savings' ? (t.owner === 'shared' ? 'save-shared' : 'save-own') : d === 'home' ? 'home' : d === 'auto' ? 'auto' : t.owner === 'shared' ? 'shared-other' : `personal-${t.owner}`;
      add(t.paidBy, to, t.amount);
    }
    for (const m of members) {
      const out = L.filter((l) => l.from === m.id).reduce((a, l) => a + l.value, 0);
      add(m.id, 'left', (incomeBy[m.id] ?? 0) - out);
    }
    const leftNodes: Node[] = members
      .map((m) => {
        const out = L.filter((l) => l.from === m.id).reduce((a, l) => a + l.value, 0);
        const inc = incomeBy[m.id] ?? 0;
        return { id: m.id, label: m.name, value: out, color: seriesVar(m.slot), sub: inc ? `${fmt(inc, true)} in` : 'paid' };
      })
      .filter((n) => n.value > 0);
    const defs: Record<string, Omit<Node, 'value' | 'id'>> = {
      home: { label: 'Home', color: seriesVar(0) },
      auto: { label: 'Automobile', color: seriesVar(2) },
      'shared-other': { label: 'Other shared', color: seriesVar(3) },
      ...Object.fromEntries(members.map((m) => [`personal-${m.id}`, { label: `${m.name}’s own`, color: seriesVar(4) }])),
      'save-shared': { label: 'Shared savings', color: seriesVar(5) },
      'save-own': { label: 'Own savings', color: seriesVar(5) },
      left: { label: 'Not yet spent', color: 'var(--ink-3)' },
    };
    const rightNodes: Node[] = Object.keys(defs)
      .map((id) => ({ id, ...defs[id], value: L.filter((l) => l.to === id).reduce((a, l) => a + l.value, 0) }))
      .filter((n) => n.value > 0.5);
    return { left: leftNodes, right: rightNodes, links: L };
  }, [txns, members, cats, fmt]);

  const compact = w < 520;
  const H = Math.max(280, right.length * 46);
  const labelL = compact ? 78 : 120;
  const labelR = compact ? 112 : 170;
  const nodeW = 10;
  const x0 = labelL, x1 = w - labelR - nodeW;
  const total = left.reduce((a, n) => a + n.value, 0);
  if (!total) return <div ref={ref} className="grid h-52 place-items-center text-sm text-ink-2">No money moved this month yet.</div>;

  const gap = 10;
  const scale = (side: Node[]) => (H - gap * (side.length - 1)) / side.reduce((a, n) => a + n.value, 0);
  const kL = scale(left), kR = scale(right);
  const k = Math.min(kL, kR);
  const place = (side: Node[]) => {
    const used = side.reduce((a, n) => a + n.value * k, 0) + gap * (side.length - 1);
    let y = (H - used) / 2;
    return new Map(side.map((n) => { const r = { y, h: n.value * k }; y += r.h + gap; return [n.id, r]; }));
  };
  const pL = place(left), pR = place(right);
  // Two-line labels need ~32px each: push overlapping ones apart, then pull back inside the box.
  const labelY = new Map<string, number>();
  {
    const want = right.map((n) => { const p = pR.get(n.id)!; return { id: n.id, y: p.y + p.h / 2 }; });
    const minGap = 34;
    for (let i = 1; i < want.length; i++) want[i].y = Math.max(want[i].y, want[i - 1].y + minGap);
    const overflow = want.length ? want[want.length - 1].y - (H - 12) : 0;
    if (overflow > 0) {
      want[want.length - 1].y -= overflow;
      for (let i = want.length - 2; i >= 0; i--) want[i].y = Math.min(want[i].y, want[i + 1].y - minGap);
    }
    want.forEach((w) => labelY.set(w.id, w.y - 8));
  }
  const offL = new Map<string, number>(), offR = new Map<string, number>();
  const ribbons = links
    .slice()
    .sort((a, b) => right.findIndex((n) => n.id === a.to) - right.findIndex((n) => n.id === b.to))
    .map((l) => {
      const a = pL.get(l.from), b = pR.get(l.to);
      if (!a || !b) return null;
      const h = l.value * k;
      const ya = a.y + (offL.get(l.from) ?? 0), yb = b.y + (offR.get(l.to) ?? 0);
      offL.set(l.from, (offL.get(l.from) ?? 0) + h);
      offR.set(l.to, (offR.get(l.to) ?? 0) + h);
      const xa = x0 + nodeW, xb = x1, mx = (xa + xb) / 2;
      const d = `M${xa},${ya} C${mx},${ya} ${mx},${yb} ${xb},${yb} L${xb},${yb + h} C${mx},${yb + h} ${mx},${ya + h} ${xa},${ya + h} Z`;
      const member = members.find((m) => m.id === l.from)!;
      return { ...l, d, color: seriesVar(member.slot), key: l.from + l.to };
    })
    .filter(Boolean) as (Link & { d: string; color: string; key: string })[];

  const active = (r: { from: string; to: string }) => !hover || hover === r.from || hover === r.to || hover === r.from + r.to;
  const hovered = ribbons.find((r) => r.key === hover);

  return (
    <div ref={ref} className="relative w-full min-w-0 overflow-hidden">
      <svg width={w} height={H} role="img" aria-label="Where each person's money went this month" className="block overflow-visible">
        <defs>
          <clipPath id="flow-reveal">
            <motion.rect x={0} y={-10} height={H + 20} initial={{ width: reduce ? w : 0 }} animate={{ width: w }} transition={{ duration: 1.4, ease: [0.65, 0, 0.35, 1], delay: 0.15 }} />
          </clipPath>
        </defs>
        <g clipPath="url(#flow-reveal)">
          {ribbons.map((r) => (
            <path
              key={r.key}
              d={r.d}
              fill={r.color}
              style={{ opacity: active(r) ? (hover ? 0.55 : 0.32) : 0.08, transition: 'opacity .2s' }}
              onMouseEnter={() => setHover(r.key)}
              onMouseLeave={() => setHover(null)}
            />
          ))}
          {right.map((n) => {
            const p = pR.get(n.id)!;
            return (
              <g key={n.id} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)} style={{ opacity: !hover || active({ from: '', to: n.id }) || ribbons.some((r) => r.to === n.id && active(r)) ? 1 : 0.35, transition: 'opacity .2s' }}>
                <rect x={x1} y={p.y} width={nodeW} height={Math.max(2, p.h)} rx={3} fill={n.color} />
                <text x={x1 + nodeW + 8} y={labelY.get(n.id)} dominantBaseline="middle" className="fill-ink text-[13px] font-medium" style={{ fontSize: compact ? 12 : 13 }}>
                  {n.label}
                  <tspan x={x1 + nodeW + 8} dy="1.25em" className="fill-ink-2" style={{ fontFamily: 'var(--font-display)', fontVariantNumeric: 'tabular-nums' }}>{fmt(n.value, true)}</tspan>
                </text>
              </g>
            );
          })}
        </g>
        {left.map((n) => {
          const p = pL.get(n.id)!;
          return (
            <g key={n.id} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)}>
              <rect x={x0} y={p.y} width={nodeW} height={p.h} rx={3} fill={n.color} />
              <text x={x0 - 10} y={p.y + p.h / 2} textAnchor="end" dominantBaseline="middle" style={{ fontSize: compact ? 13 : 15 }} className="fill-ink font-semibold">
                {n.label}
                <tspan x={x0 - 10} dy="1.3em" className="fill-ink-2 font-normal" style={{ fontSize: 12 }}>{n.sub}</tspan>
              </text>
            </g>
          );
        })}
      </svg>
      {hovered && (
        <div className="panel pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 rounded-xl px-3 py-1.5 text-[13px]">
          <b>{members.find((m) => m.id === hovered.from)?.name}</b> → {right.find((n) => n.id === hovered.to)?.label}: <span className="num font-semibold">{fmt(hovered.value)}</span>
        </div>
      )}
    </div>
  );
}
