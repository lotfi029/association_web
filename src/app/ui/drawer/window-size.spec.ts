import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AMS_WINDOW_SIDEBAR,
  createWindowSize,
  maxSizeFor,
  modeFor,
  nameFor,
  snapsFor,
  snapValue,
  storageKey,
  WindowInitialSize,
} from './window-size';

function setViewport(width: number, height = 900): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
  window.dispatchEvent(new Event('resize'));
}

function store(opts: { key?: string; initial?: WindowInitialSize; page?: boolean; sidebar?: number } = {}) {
  TestBed.configureTestingModule({ providers: [{ provide: AMS_WINDOW_SIDEBAR, useValue: signal(opts.sidebar ?? 256) }] });
  return TestBed.runInInjectionContext(() =>
    createWindowSize({ sizeKey: () => opts.key ?? 'spec', initialSize: () => opts.initial ?? 'm', canOpenPage: () => opts.page ?? true }),
  );
}

/** SFW: the window's size store alone - the maths, the three modes, the remembered size per kind. */
describe('window-size (SFW)', () => {
  beforeEach(() => {
    localStorage.clear();
    setViewport(1440);
  });
  afterEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('picks the mode by the viewport width (900 and 560, as the breakpoints)', () => {
    expect(modeFor(1440)).toBe('desktop');
    expect(modeFor(901)).toBe('desktop');
    expect(modeFor(900)).toBe('narrow');
    expect(modeFor(561)).toBe('narrow');
    expect(modeFor(560)).toBe('phone');
  });

  it('desktop: four snaps, the last up to the sidebar minus the two gaps', () => {
    expect(maxSizeFor('desktop', 1440, 256, false)).toBe(1160);
    expect(snapsFor('desktop', 1440, 256).map((s) => [s.name, s.value])).toEqual([
      ['ضيّقة', 420],
      ['متوسطة', 640],
      ['عريضة', 880],
      ['حتى القائمة', 1160],
    ]);
    // the rail: the largest grows; a screen too small for 880 drops that snap
    expect(maxSizeFor('desktop', 1440, 72, false)).toBe(1344);
    expect(snapsFor('desktop', 1000, 256).map((s) => s.value)).toEqual([420, 640, 720]);
  });

  it('snaps within 48 px, keeps an exact width otherwise, and clamps to [360, max]', () => {
    expect(snapValue('desktop', 660, 1440, 256)).toBe(640);
    expect(snapValue('desktop', 700, 1440, 256)).toBe(700);
    expect(nameFor('desktop', 700, 1440, 256)).toBe('مخصّصة');
    expect(snapValue('desktop', 1130, 1440, 256)).toBe(1160);
    expect(snapValue('desktop', 100, 1440, 256)).toBe(360);
    expect(snapValue('desktop', 5000, 1440, 256)).toBe(1160);
  });

  it('narrow: 50 %, 75 % and the full width minus 16 px; the sidebar is ignored', () => {
    expect(snapsFor('narrow', 820, 256).map((s) => s.value)).toEqual([410, 615, 804]);
    expect(maxSizeFor('narrow', 820, 256, false)).toBe(804);
  });

  it('phone: two heights; the page opens above 90, a window with no page stops at 92', () => {
    expect(snapsFor('phone', 390, 0).map((s) => s.value)).toEqual([50, 75]);
    expect(snapValue('phone', 70, 390, 0)).toBe(75);
    expect(snapValue('phone', 55, 390, 0)).toBe(50);
    expect(maxSizeFor('phone', 390, 0, true)).toBe(90);
    expect(maxSizeFor('phone', 390, 0, false)).toBe(92);
  });

  it('starts at the first size of its kind, saves per sizeKey and restores it', () => {
    const a = store({ key: 'loan' });
    a.load();
    expect(a.size()).toBe(640);
    a.set(880);
    expect(JSON.parse(localStorage.getItem(storageKey('loan'))!)).toEqual({ w: 880 });
    TestBed.resetTestingModule();
    const b = store({ key: 'loan' });
    b.load();
    expect(b.size()).toBe(880);
    TestBed.resetTestingModule();
    const other = store({ key: 'fund' });
    other.load();
    expect(other.size()).toBe(640);
  });

  it('the wide wizard starts at 880 (initialSize l)', () => {
    const s = store({ initial: 'l' });
    s.load();
    expect(s.size()).toBe(880);
  });

  it('clamps a remembered width to a smaller screen, and maxWidth follows a resize', () => {
    localStorage.setItem(storageKey('spec'), JSON.stringify({ w: 1300 }));
    const s = store();
    s.load();
    expect(s.max()).toBe(1160);
    expect(s.size()).toBe(1160);
    setViewport(1200);
    expect(s.max()).toBe(920);
    expect(s.size()).toBe(920);
  });

  it('reads the sidebar width only on desktop', () => {
    setViewport(820);
    const s = store({ sidebar: 256 });
    expect(s.mode()).toBe('narrow');
    expect(s.max()).toBe(804);
  });

  it('keys: steps of 40, Home / End, double-click back to 640', () => {
    const s = store();
    s.load();
    s.step(1);
    expect(s.size()).toBe(680);
    s.step(-1);
    s.step(-1);
    expect(s.size()).toBe(600);
    s.toSmallest();
    expect(s.size()).toBe(420);
    s.toLargest();
    expect(s.size()).toBe(1160);
    s.reset();
    expect(s.size()).toBe(640);
  });

  it('a drag never saves until release; past the largest size with a page it opens the page', () => {
    const s = store();
    s.load();
    s.startDrag();
    s.dragTo(700);
    expect(s.dragging()).toBe(true);
    expect(localStorage.getItem(storageKey('spec'))).toBeNull();
    s.dragTo(1160 + 61);
    expect(s.overshoot()).toBe(true);
    expect(s.size()).toBe(1160);
    expect(s.endDrag()).toBe('page');
    expect(localStorage.getItem(storageKey('spec'))).toBeNull();
  });

  it('with no page there is no overshoot: the release stops at the largest size', () => {
    const s = store({ page: false });
    s.load();
    s.startDrag();
    s.dragTo(2000);
    expect(s.overshoot()).toBe(false);
    expect(s.endDrag()).toBe('kept');
    expect(s.size()).toBe(1160);
  });

  it('narrow: the first width is 60 % and is remembered as a fraction', () => {
    setViewport(800);
    const s = store({ key: 'n' });
    s.load();
    expect(s.size()).toBe(480);
    s.set(600);
    expect(JSON.parse(localStorage.getItem(storageKey('n'))!)).toEqual({ n: 0.75 });
  });

  it('phone: half first, the keys switch the heights, the height is remembered', () => {
    setViewport(390, 844);
    const s = store({ key: 'p' });
    s.load();
    expect(s.mode()).toBe('phone');
    expect(s.size()).toBe(50);
    s.step(1);
    expect(s.size()).toBe(75);
    expect(JSON.parse(localStorage.getItem(storageKey('p'))!)).toEqual({ h: 75 });
    s.step(-1);
    expect(s.size()).toBe(50);
    s.startDrag();
    s.dragTo(95);
    expect(s.endDrag()).toBe('page');
  });

  describe('SFW-FIX-1: a window open across a breakpoint takes the new mode\'s size', () => {
    it('desktop 640 → phone: half (50 dvh), never the px value clamped to 92', () => {
      const s = store({ key: 'x' });
      s.load();
      expect(s.size()).toBe(640);
      setViewport(390, 844);
      expect(s.mode()).toBe('phone');
      expect(s.size()).toBe(50);
    });

    it('desktop → phone uses the remembered height when there is one', () => {
      localStorage.setItem(storageKey('x'), JSON.stringify({ w: 700, h: 75 }));
      const s = store({ key: 'x' });
      s.load();
      expect(s.size()).toBe(700);
      setViewport(390, 844);
      expect(s.size()).toBe(75);
    });

    it('phone 75 → narrow: 60 % of the screen, or the remembered fraction; back to desktop: the remembered width', () => {
      setViewport(390, 844);
      const s = store({ key: 'y' });
      s.load();
      s.step(1);
      expect(s.size()).toBe(75);
      setViewport(820);
      expect(s.mode()).toBe('narrow');
      expect(s.size()).toBe(Math.round(820 * 0.6));
      s.set(615);
      setViewport(390, 844);
      expect(s.size()).toBe(75);
      setViewport(820);
      expect(s.size()).toBe(615);
      localStorage.setItem(storageKey('y'), JSON.stringify({ ...JSON.parse(localStorage.getItem(storageKey('y'))!), w: 880 }));
      setViewport(1440);
      expect(s.mode()).toBe('desktop');
      expect(s.size()).toBe(880);
    });

    it('a mode change never saves', () => {
      const s = store({ key: 'z' });
      s.load();
      setViewport(390, 844);
      setViewport(820);
      setViewport(1440);
      expect(localStorage.getItem(storageKey('z'))).toBeNull();
    });

    it('a drag cut by a breakpoint ends without saving', () => {
      const s = store({ key: 'd' });
      s.load();
      s.startDrag();
      s.dragTo(900);
      setViewport(390, 844);
      expect(s.dragging()).toBe(false);
      expect(s.overshoot()).toBe(false);
      s.dragTo(80);
      expect(s.endDrag()).toBe('kept');
      expect(s.size()).toBe(50);
      expect(localStorage.getItem(storageKey('d'))).toBeNull();
    });
  });

  it('SFW-FIX-3: cancelDrag ends a drag with no size change and nothing saved', () => {
    const s = store({ key: 'c' });
    s.load();
    s.set(700);
    const before = localStorage.getItem(storageKey('c'));
    s.startDrag();
    s.cancelDrag();
    expect(s.dragging()).toBe(false);
    expect(s.size()).toBe(700);
    expect(localStorage.getItem(storageKey('c'))).toBe(before);
  });
});
