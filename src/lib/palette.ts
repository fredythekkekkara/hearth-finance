/**
 * Categorical series palette — validated order (adjacent CVD ΔE ≥ 8 in both modes).
 * Colour follows the entity: each person and each division owns one fixed slot.
 */
export const SERIES_LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const SERIES_DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];

export const seriesVar = (slot: number) => `var(--series-${(slot % 8) + 1})`;

/** Status colours are reserved for good / over-budget states and always ship with an icon or label. */
export const STATUS = {
  good: 'var(--status-good)',
  warn: 'var(--status-warn)',
  bad: 'var(--status-bad)',
};
