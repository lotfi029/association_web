import { DestroyRef, Injectable, effect, inject, untracked } from '@angular/core';

/** How long a closed overlay's opener row stays pending — a list reload that lands later than this gives up to the h1. */
export const FOCUS_RETURN_MS = 3000;

/**
 * CR-WEB-FU (CW-6, C-3): focus goes back to the row that opened an overlay even when the list reloaded meanwhile.
 * `cdkTrapFocusAutoCapture` gives focus back to the element it captured — but a list that reloads (a save) re-renders
 * its rows, the captured `<tr>` is gone, and focus lands on `<body>`. Both orders are covered:
 * - the reload happened while the overlay was open, then it closes: `closed()` finds the re-rendered row (same
 *   `data-row-id`) at once;
 * - it closes first and the reload lands after: the id stays pending for 3 s, and `ams-table` calls `claim()` after
 *   every render, so the new row takes focus the moment it exists.
 * Only while focus is on `<body>` (or nowhere): a focus the user or the CDK already placed is never moved. After 3 s with
 * focus still on `<body>`, the page `h1` (made focusable with `tabindex="-1"`) gets it.
 */
@Injectable({ providedIn: 'root' })
export class FocusReturn {
  private lastActivated: { readonly rowId: string; readonly at: number } | null = null;
  private pending: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** `ams-table`: a row was opened (click or Enter). */
  activated(rowId: string): void {
    this.lastActivated = { rowId, at: Date.now() };
  }

  /** An overlay opened: the opener row is the focused one, else the row activated just before. */
  opened(): string | null {
    const fromFocus = rowIdOf(document.activeElement);
    if (fromFocus) return fromFocus;
    const last = this.lastActivated;
    return last && Date.now() - last.at < 1000 ? last.rowId : null;
  }

  /** The overlay closed. Runs after the CDK's own restore (next macrotask). */
  closed(rowId: string | null): void {
    this.clearTimer();
    this.pending = rowId;
    setTimeout(() => {
      if (this.pending) this.claim(document);
      if (this.pending !== null || focusIsLost()) {
        this.clearTimer();
        this.timer = setTimeout(() => this.giveUp(), FOCUS_RETURN_MS);
      }
    });
  }

  /** `ams-table` after each render: focuses the pending row if it is rendered under `root` and focus is lost. */
  claim(root: ParentNode): void {
    const id = this.pending;
    if (!id) return;
    if (!focusIsLost()) {
      // On the old copy of the same row (the CDK restored it, the reload has not landed yet): stay pending — that row is
      // about to be replaced. Anywhere else: the user (or the CDK) placed focus, so it is left alone.
      if (rowIdOf(document.activeElement) === id) return;
      this.pending = null;
      this.clearTimer();
      return;
    }
    const row = [...root.querySelectorAll<HTMLElement>('[data-row-id]')].find((r) => r.dataset['rowId'] === id);
    if (!row) return;
    row.focus();
    this.pending = null;
    this.clearTimer();
  }

  private giveUp(): void {
    this.timer = null;
    this.pending = null;
    if (!focusIsLost()) return;
    const h1 = document.querySelector<HTMLElement>('main h1, h1');
    if (!h1) return;
    if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1');
    h1.focus();
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

/** Registers the calling overlay (injection context): records the opener row on open, hands it back on close.
 * SFW: `skip()` true at close time (the window left for the record's page) hands nothing back — the page replaces the
 * list, so there is no opener row to return to. */
export function useFocusReturn(open: () => boolean, skip: () => boolean = () => false): void {
  const focus = inject(FocusReturn);
  let wasOpen = false;
  let opener: string | null = null;
  const close = (): void => {
    if (!skip()) focus.closed(opener);
    opener = null;
  };
  effect(() => {
    const isOpen = open();
    untracked(() => {
      if (isOpen && !wasOpen) opener = focus.opened();
      if (!isOpen && wasOpen) close();
      wasOpen = isOpen;
    });
  });
  inject(DestroyRef).onDestroy(() => {
    if (wasOpen) close();
  });
}

/** After a press outside an overlay: the press put focus on something else (a field, a button), so it is the user's and is
 * not taken back to the opener. False while focus is nowhere or still in one of `own` (the overlay, its opener). */
export function focusIsElsewhere(...own: readonly (Node | null | undefined)[]): boolean {
  return !focusIsLost() && !own.some((node) => node?.contains(document.activeElement));
}

function rowIdOf(element: Element | null): string | null {
  return element?.closest<HTMLElement>('[data-row-id]')?.dataset['rowId'] ?? null;
}

function focusIsLost(): boolean {
  const a = document.activeElement;
  return !a || a === document.body || a === document.documentElement;
}
