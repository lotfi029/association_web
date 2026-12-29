// PROTOTYPE - throwaway (branch prototype/sponsors-page), never merged. No tests, no saving.
// The question: what should «الكفلاء» look like as a page of its own in the sidebar?
// Three layouts of `/sponsors`, switched by `?variant=a|b|c` (the dark bar at the top, clear of the pager and the windows' buttons, or the arrow keys); `?money=0` shows a person who
// may not see money.
import { Component, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { said, seesMoney } from './prototype-data';
import { VariantA } from './variant-a';
import { VariantB } from './variant-b';
import { VariantC } from './variant-c';

const VARIANTS = [
  { key: 'a', name: 'أ · القائمة' },
  { key: 'b', name: 'ب · المتابعة' },
  { key: 'c', name: 'ج · الملف' },
] as const;

@Component({
  selector: 'app-sponsors-prototype',
  imports: [VariantA, VariantB, VariantC],
  host: { '(document:keydown)': 'key($event)' },
  template: `
    @switch (variant().key) {
      @case ('b') { <app-sponsors-variant-b /> }
      @case ('c') { <app-sponsors-variant-c /> }
      @default { <app-sponsors-variant-a /> }
    }
    @if (said(); as text) { <p class="said" role="status">{{ text }}</p> }
    <div class="bar" role="group" aria-label="النموذج">
      <button type="button" (click)="step(-1)" aria-label="التصميم السابق">›</button>
      <b>{{ variant().name }}</b>
      <button type="button" (click)="step(1)" aria-label="التصميم التالي">‹</button>
      <button type="button" class="bar__money" (click)="go({ money: seesMoney() ? '0' : null })">{{ seesMoney() ? 'يرى المبالغ' : 'لا يرى المبالغ' }}</button>
    </div>
  `,
  styles: `
    :host { display: contents; }
    .bar { position: fixed; z-index: 9000; top: 11px; left: 90px; display: flex; align-items: center; gap: 4px; padding: 4px 6px; border-radius: 999px;
      background: var(--text); color: var(--surface); box-shadow: 0 6px 20px rgb(0 0 0 / 0.35); font-size: var(--fs-sm); white-space: nowrap; }
    .bar b { min-width: 86px; text-align: center; }
    .bar button { min-width: 36px; height: 36px; border: 0; border-radius: 999px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
    .bar button:hover { background: rgb(255 255 255 / 0.18); }
    .bar .bar__money { padding: 0 10px; border-inline-start: 1px solid rgb(255 255 255 / 0.3); border-radius: 0 0 0 0; }
    .said { position: fixed; z-index: 9001; bottom: 64px; left: 50%; transform: translateX(-50%); margin: 0; padding: var(--s2) var(--s4); border-radius: var(--r-btn); background: var(--heading); color: var(--surface); max-width: 90vw; }
    @media (max-width: 900px) { .bar { left: 50%; transform: translateX(-50%); } .said { bottom: 150px; } }
  `,
})
export class SponsorsPrototype {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly said = said;
  protected readonly seesMoney = seesMoney;
  protected readonly variant = computed(() => VARIANTS.find((v) => v.key === this.query().get('variant')) ?? VARIANTS[0]);

  constructor() {
    effect(() => seesMoney.set(this.query().get('money') !== '0'));
  }

  protected step(by: number): void {
    const at = VARIANTS.findIndex((v) => v.key === this.variant().key);
    this.go({ variant: VARIANTS[(at + by + VARIANTS.length) % VARIANTS.length].key, open: null });
  }
  protected go(queryParams: Record<string, string | null>): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge' });
  }
  /** Right to left: the left arrow is the next one. Not while typing or moving inside tabs and menus. */
  protected key(e: KeyboardEvent): void {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.defaultPrevented) return;
    if ((e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable], [role=tablist], [role=radiogroup], [role=menu], [role=dialog]')) return;
    this.step(e.key === 'ArrowLeft' ? 1 : -1);
  }
}
