import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FOCUS_RETURN_MS, FocusReturn } from './focus-return';

/** CW-6 / C-3: focus goes back to the opener row in both orders (reload then close, close then reload), else the h1. */
describe('FocusReturn (CW-6, C-3)', () => {
  let focus: FocusReturn;
  let list: HTMLElement;
  let drawerButton: HTMLButtonElement;

  const row = (id: string) => {
    const tr = document.createElement('div');
    tr.dataset['rowId'] = id;
    tr.tabIndex = 0;
    tr.textContent = id;
    return tr;
  };
  /** A reload: every row replaced by a new element with the same id. */
  const reload = () => {
    const ids = [...list.querySelectorAll<HTMLElement>('[data-row-id]')].map((r) => r.dataset['rowId']!);
    list.replaceChildren(...ids.map(row));
  };
  const next = () => vi.advanceTimersByTime(1);

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<main><h1>المخازن</h1></main>';
    list = document.createElement('div');
    list.append(row('r1'), row('r2'));
    document.querySelector('main')!.append(list);
    drawerButton = document.createElement('button');
    document.body.append(drawerButton);
    focus = TestBed.inject(FocusReturn);
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('(a) the list reloaded while the overlay was open: on close, the new copy of the row is focused', () => {
    list.querySelector<HTMLElement>('[data-row-id="r2"]')!.focus();
    const opener = focus.opened();
    drawerButton.focus();
    reload(); // the save reloads the list under the drawer
    drawerButton.remove(); // the drawer closes; the CDK's restore target is gone → <body>
    focus.closed(opener);
    next();
    expect((document.activeElement as HTMLElement).dataset['rowId']).toBe('r2');
    expect(document.activeElement!.isConnected).toBe(true);
  });

  it('(b) closed first, the reload lands after: the new row takes focus when rendered', () => {
    const r1 = list.querySelector<HTMLElement>('[data-row-id="r1"]')!;
    r1.focus();
    const opener = focus.opened();
    drawerButton.focus();
    r1.focus(); // the CDK restores focus to the (still present) old row on close
    focus.closed(opener);
    next();
    expect(document.activeElement).toBe(r1);
    reload(); // the save's reload lands: the old row is gone, focus falls to <body>
    expect(document.activeElement).toBe(document.body);
    focus.claim(list); // ams-table's afterRenderEffect
    expect((document.activeElement as HTMLElement).dataset['rowId']).toBe('r1');
    expect(document.activeElement).not.toBe(r1);
  });

  it('a focus the user placed elsewhere is never moved', () => {
    list.querySelector<HTMLElement>('[data-row-id="r1"]')!.focus();
    const opener = focus.opened();
    focus.closed(opener);
    const other = document.createElement('input');
    document.body.append(other);
    other.focus();
    next();
    reload();
    focus.claim(list);
    expect(document.activeElement).toBe(other);
  });

  it('no opener row (or it never comes back): after 3 s on <body>, the page h1', () => {
    focus.closed(null);
    next();
    expect(document.activeElement).toBe(document.body);
    vi.advanceTimersByTime(FOCUS_RETURN_MS);
    expect(document.activeElement?.tagName).toBe('H1');
    expect(document.activeElement?.getAttribute('tabindex')).toBe('-1');
  });

  it('opened() falls back to the row activated just before (focus already moved)', () => {
    focus.activated('r2');
    drawerButton.focus();
    expect(focus.opened()).toBe('r2');
  });
});
