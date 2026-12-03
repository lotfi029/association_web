/**
 * KH (the kitchen home): shared types of the six `ui/chart` components. Every colour is a token (`ChartTone` maps to
 * a CSS variable); `ui` can't import `core`, so the caller passes its formatter. Each chart also renders an `.sr-only`
 * table with the same figures, so a screen reader never depends on the drawing.
 */
export type ChartTone = 'planned' | 'produced' | 'distributed' | 'accent' | 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export interface ChartSeries {
  readonly key: string;
  readonly label: string;
  readonly tone: ChartTone;
}

/** A figure to text; null means "no figure" and should read «—». */
export type ChartFormat = (value: number | null) => string;

export const defaultChartFormat: ChartFormat = (v) => (v === null || v === undefined || Number.isNaN(v) ? '—' : String(v));

/** The CSS variable of a tone. */
export function toneVar(tone: ChartTone): string {
  switch (tone) {
    case 'planned':
      return 'var(--chart-planned)';
    case 'produced':
      return 'var(--chart-produced)';
    case 'distributed':
      return 'var(--chart-distributed)';
    case 'neutral':
      return 'var(--text-4)';
    default:
      return `var(--${tone})`;
  }
}

/** Percent of `value` against `max`, clamped to 0..100; 0 when max ≤ 0 or the value is missing. */
export function percentOf(value: number | null, max: number): number {
  if (value === null || !Number.isFinite(value) || max <= 0) return 0;
  return Math.min(100, Math.max(0, (value / max) * 100));
}
