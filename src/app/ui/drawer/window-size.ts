import { computed, DestroyRef, inject, InjectionToken, Signal, signal } from '@angular/core';
import { readJson, writeJson } from '@util/safe-storage';

/**
 * SFW (side floating window, option A): the record window's size. The window floats at the inline end (the left in RTL,
 * opposite the sidebar); the user drags its inner edge, it snaps to set sizes, and full size is never a window: past the
 * largest size the record's own page opens (`AmsDrawer.openAsPage`).
 *
 * Three modes, by the viewport width (the same numbers as `_breakpoints.scss`):
 * - desktop (> 900 px): a width in px. Snaps 420 «ضيّقة», 640 «متوسطة», 880 «عريضة» and «حتى القائمة» (the screen minus the
 *   sidebar minus the two gaps). Never below 360.
 * - narrow (561–900 px): a width in px. The sidebar is off-canvas here, so the snaps are 50 %, 75 % and the full width
 *   minus the two gaps; the first width is 60 %.
 * - phone (≤ 560 px): a bottom sheet; the size is a height in dvh, «نصف» 50 and «ثلاثة أرباع» 75. Above 90 the page opens;
 *   a window with no page stops at 92.
 */
export type WindowMode = 'desktop' | 'narrow' | 'phone';
export type WindowInitialSize = 's' | 'm' | 'l';

export interface WindowSnap {
  readonly name: string;
  readonly value: number;
}

export const WIN = {
  min: 360,
  s: 420,
  m: 640,
  l: 880,
  gap: 12,
  gapNarrow: 8,
  /** A release this close to a snap lands on it. */
  snapWithin: 48,
  /** Dragging this far past the largest size opens the page (desktop / narrow). */
  overshoot: 60,
  step: 40,
  narrowAt: 900,
  phoneAt: 560,
  phoneHalf: 50,
  phoneThreeQuarters: 75,
  /** Phone: a height above this opens the page. */
  phoneOpenAbove: 90,
  /** Phone: a window with no page stops here. */
  phoneMax: 92,
  phoneMin: 30,
} as const;

export const SIZE_NAMES = {
  s: 'ضيّقة',
  m: 'متوسطة',
  l: 'عريضة',
  max: 'حتى القائمة',
  custom: 'مخصّصة',
  half: 'نصف',
  threeQuarters: 'ثلاثة أرباع',
  full: 'كامل العرض',
} as const;

export const OPEN_PAGE_HINT = 'اترك لفتح الصفحة الكاملة';

/**
 * The width the sidebar takes on desktop (256, or the 72 px rail). `layout/shell` provides it from a `ResizeObserver`
 * on the sidebar, so `ui` never imports `layout`. Read in desktop mode only: below 900 px the sidebar is an off-canvas
 * panel that still measures 256 px. Without a provider (tests, a page outside the shell) it is 0.
 */
export const AMS_WINDOW_SIDEBAR = new InjectionToken<Signal<number>>('AMS_WINDOW_SIDEBAR');

export function modeFor(viewportWidth: number): WindowMode {
  if (viewportWidth <= WIN.phoneAt) return 'phone';
  if (viewportWidth <= WIN.narrowAt) return 'narrow';
  return 'desktop';
}

/** The largest size the window may take as a window (desktop / narrow: px; phone: dvh). */
export function maxSizeFor(mode: WindowMode, vw: number, sidebar: number, canOpenPage: boolean): number {
  if (mode === 'phone') return canOpenPage ? WIN.phoneOpenAbove : WIN.phoneMax;
  if (mode === 'narrow') return Math.max(0, vw - 2 * WIN.gapNarrow);
  return Math.max(WIN.min, vw - sidebar - 2 * WIN.gap);
}

export function minSizeFor(mode: WindowMode, vw: number): number {
  if (mode === 'phone') return WIN.phoneMin;
  if (mode === 'narrow') return Math.min(WIN.min, Math.round(vw * 0.5));
  return WIN.min;
}

/** The snap sizes, smallest first; the last one is always the largest window. */
export function snapsFor(mode: WindowMode, vw: number, sidebar: number): readonly WindowSnap[] {
  if (mode === 'phone') {
    return [
      { name: SIZE_NAMES.half, value: WIN.phoneHalf },
      { name: SIZE_NAMES.threeQuarters, value: WIN.phoneThreeQuarters },
    ];
  }
  if (mode === 'narrow') {
    const max = maxSizeFor(mode, vw, 0, false);
    return [
      { name: SIZE_NAMES.half, value: Math.round(vw * 0.5) },
      { name: SIZE_NAMES.threeQuarters, value: Math.round(vw * 0.75) },
      { name: SIZE_NAMES.full, value: max },
    ];
  }
  const max = maxSizeFor(mode, vw, sidebar, false);
  const fixed: WindowSnap[] = [
    { name: SIZE_NAMES.s, value: WIN.s },
    { name: SIZE_NAMES.m, value: WIN.m },
    { name: SIZE_NAMES.l, value: WIN.l },
  ].filter((s) => s.value < max);
  return [...fixed, { name: SIZE_NAMES.max, value: max }];
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Desktop / narrow: the nearest snap within 48 px, else the exact value; always clamped to [min, max]. Phone: the nearer
 * of the two heights. */
export function snapValue(mode: WindowMode, value: number, vw: number, sidebar: number): number {
  const snaps = snapsFor(mode, vw, sidebar);
  const min = minSizeFor(mode, vw);
  const max = maxSizeFor(mode, vw, sidebar, false);
  if (mode === 'phone') {
    const nearest = snaps.reduce((a, b) => (Math.abs(b.value - value) < Math.abs(a.value - value) ? b : a));
    return nearest.value;
  }
  let best: WindowSnap | null = null;
  for (const s of snaps) {
    const d = Math.abs(s.value - value);
    if (d <= WIN.snapWithin && (!best || d < Math.abs(best.value - value))) best = s;
  }
  return clamp(best ? best.value : Math.round(value), min, max);
}

export function nameFor(mode: WindowMode, value: number, vw: number, sidebar: number): string {
  return snapsFor(mode, vw, sidebar).find((s) => s.value === value)?.name ?? SIZE_NAMES.custom;
}

/** What is remembered per kind of window: a desktop width in px, a narrow width as a fraction of the screen, a phone
 * height in dvh. Never a token or personal data. */
interface StoredSize {
  readonly w?: number;
  readonly n?: number;
  readonly h?: number;
}

export function storageKey(sizeKey: string): string {
  return `ams.win.${sizeKey}`;
}

export interface WindowSizeOptions {
  readonly sizeKey: () => string;
  readonly initialSize: () => WindowInitialSize;
  readonly canOpenPage: () => boolean;
}

export interface WindowSize {
  readonly mode: Signal<WindowMode>;
  /** Desktop / narrow: px; phone: dvh. */
  readonly size: Signal<number>;
  readonly dragging: Signal<boolean>;
  /** Dragged past the largest size with a page to open: releasing opens it. */
  readonly overshoot: Signal<boolean>;
  readonly min: Signal<number>;
  readonly max: Signal<number>;
  readonly sizeName: Signal<string>;
  readonly snaps: Signal<readonly WindowSnap[]>;
  /** Loads the remembered size for this kind of window (or the first size), clamped to this screen. */
  load(): void;
  /** Sets the size (clamped) and saves it. */
  set(value: number): void;
  step(direction: 1 | -1): void;
  toSmallest(): void;
  toLargest(): void;
  /** Double-click: the default size. */
  reset(): void;
  startDrag(): void;
  /** The raw pointer size during a drag (px or dvh). */
  dragTo(raw: number): void;
  /** Ends a drag: `'page'` when the release should open the page, else snaps and saves. */
  endDrag(): 'page' | 'kept';
}

/** One store per window instance (injection context). */
export function createWindowSize(options: WindowSizeOptions): WindowSize {
  const sidebarSource = inject(AMS_WINDOW_SIDEBAR, { optional: true });
  const viewport = signal(readViewport());
  if (typeof window !== 'undefined') {
    const onResize = (): void => viewport.set(readViewport());
    window.addEventListener('resize', onResize);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('resize', onResize));
  }

  const mode = computed(() => modeFor(viewport().w));
  const sidebar = computed(() => (mode() === 'desktop' ? (sidebarSource?.() ?? 0) : 0));
  const raw = signal<number | null>(null);
  const dragging = signal(false);
  const overshoot = signal(false);

  const min = computed(() => minSizeFor(mode(), viewport().w));
  const max = computed(() => maxSizeFor(mode(), viewport().w, sidebar(), false));
  const snaps = computed(() => snapsFor(mode(), viewport().w, sidebar()));

  const firstSize = (): number => {
    const m = mode();
    const vw = viewport().w;
    if (m === 'phone') return WIN.phoneHalf;
    if (m === 'narrow') return Math.round(vw * 0.6);
    return WIN[options.initialSize()];
  };

  /** The size shown: clamped to this screen, every time the screen changes. */
  const size = computed(() => {
    const value = raw() ?? firstSize();
    if (mode() === 'phone' && dragging()) return clamp(value, min(), options.canOpenPage() ? 100 : WIN.phoneMax);
    return clamp(value, min(), max());
  });
  const sizeName = computed(() => nameFor(mode(), size(), viewport().w, sidebar()));

  const save = (): void => {
    const key = storageKey(options.sizeKey());
    const stored = readJson<StoredSize>(key, {});
    const m = mode();
    const value = size();
    const next: StoredSize =
      m === 'desktop' ? { ...stored, w: value } : m === 'narrow' ? { ...stored, n: value / viewport().w } : { ...stored, h: value };
    writeJson(key, next);
  };

  const set = (value: number): void => {
    raw.set(clamp(value, min(), max()));
    save();
  };

  return {
    mode,
    size,
    dragging,
    overshoot,
    min,
    max,
    sizeName,
    snaps,
    load(): void {
      const stored = readJson<StoredSize | null>(storageKey(options.sizeKey()), null);
      const m = mode();
      let value: number | undefined;
      if (stored && typeof stored === 'object') {
        if (m === 'desktop' && typeof stored.w === 'number') value = stored.w;
        if (m === 'narrow' && typeof stored.n === 'number') value = stored.n * viewport().w;
        if (m === 'phone' && typeof stored.h === 'number') value = stored.h;
      }
      raw.set(value === undefined || !Number.isFinite(value) ? null : Math.round(value));
    },
    set,
    step(direction): void {
      if (mode() === 'phone') {
        set(direction > 0 ? WIN.phoneThreeQuarters : WIN.phoneHalf);
        return;
      }
      set(size() + direction * WIN.step);
    },
    toSmallest(): void {
      set(snaps()[0].value);
    },
    toLargest(): void {
      const s = snaps();
      set(s[s.length - 1].value);
    },
    reset(): void {
      set(mode() === 'desktop' ? WIN.m : firstSize());
    },
    startDrag(): void {
      dragging.set(true);
      overshoot.set(false);
    },
    dragTo(value: number): void {
      raw.set(value);
      const limit = mode() === 'phone' ? WIN.phoneOpenAbove : max() + WIN.overshoot;
      overshoot.set(options.canOpenPage() && value > limit);
    },
    endDrag(): 'page' | 'kept' {
      const wasOvershoot = overshoot();
      dragging.set(false);
      overshoot.set(false);
      if (wasOvershoot) {
        raw.set(snapValue(mode(), Math.min(raw() ?? firstSize(), max()), viewport().w, sidebar()));
        return 'page';
      }
      raw.set(snapValue(mode(), clamp(raw() ?? firstSize(), min(), max()), viewport().w, sidebar()));
      save();
      return 'kept';
    },
  };
}

function readViewport(): { w: number; h: number } {
  return typeof window === 'undefined' ? { w: 1440, h: 900 } : { w: window.innerWidth, h: window.innerHeight };
}
