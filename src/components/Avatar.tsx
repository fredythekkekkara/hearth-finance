import { seriesVar } from '../lib/palette';

/** Initials on the person's fixed colour — the same colour they wear in every chart. */
export function Avatar({ name, slot, size = 36, ring }: { name: string; slot: number; size?: number; ring?: boolean }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '?';
  return (
    <span
      className="display inline-grid flex-none place-items-center rounded-full font-bold text-white"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.38,
        background: seriesVar(slot),
        boxShadow: ring ? '0 0 0 3px var(--surface), 0 0 0 5px var(--brass)' : undefined,
        textShadow: '0 1px 2px rgba(0,0,0,.25)',
      }}
      aria-hidden
    >
      {initials}
    </span>
  );
}
