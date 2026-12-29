import { DestroyRef, ElementRef, afterRenderEffect, inject } from '@angular/core';

/**
 * KN: a popup (a calendar, a menu) that is `position: fixed`, placed under its anchor - or above it when there is more room
 * there - with its right edge on the anchor's right edge (RTL), or its left on the left where that has no room, and kept inside the screen. It is placed after every
 * render while open and on every scroll (any scroller, capture) and resize, so a dialog body, a drawer or a table
 * never cuts it off. Call it in the component's constructor; the popup's own styles set `position: fixed`.
 */
export function useFixedPopup(isOpen: () => boolean, anchorSelector: string, popSelector: string, maxWidth: number): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const place = (): void => {
    const anchor = host.querySelector<HTMLElement>(anchorSelector);
    const pop = host.querySelector<HTMLElement>(popSelector);
    if (!anchor || !pop) return;
    const gap = 6;
    const edge = 8;
    const r = anchor.getBoundingClientRect();
    const width = Math.min(maxWidth, window.innerWidth - 2 * edge);
    pop.style.width = `${width}px`;
    const height = pop.offsetHeight;
    const below = window.innerHeight - r.bottom - gap - edge;
    const above = r.top - gap - edge;
    let top = below >= height || below >= above ? r.bottom + gap : r.top - gap - height;
    top = Math.max(edge, Math.min(top, window.innerHeight - edge - height));
    let left = r.right - width;
    if (left < edge && r.left + width <= window.innerWidth - edge) left = r.left;
    left = Math.max(edge, Math.min(left, window.innerWidth - edge - width));
    pop.style.top = `${top}px`;
    pop.style.left = `${left}px`;
    // An ancestor with a transform makes `fixed` relative to it: measure and correct once.
    const got = pop.getBoundingClientRect();
    pop.style.top = `${top + (top - got.top)}px`;
    pop.style.left = `${left + (left - got.left)}px`;
  };
  const onMove = (event: Event): void => {
    if (!isOpen()) return;
    const target = event.target;
    if (target instanceof Node && host.querySelector(popSelector)?.contains(target)) return;
    place();
  };
  document.addEventListener('scroll', onMove, true);
  window.addEventListener('resize', onMove);
  inject(DestroyRef).onDestroy(() => {
    document.removeEventListener('scroll', onMove, true);
    window.removeEventListener('resize', onMove);
  });
  afterRenderEffect(() => {
    if (isOpen()) place();
  });
}
