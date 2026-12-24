import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { COOK, lineProviders, newWorld, writes } from '../lines/line.fixture';
import { KitchenWarehousesTab } from './kitchen-warehouses-tab';

/** association_docs#92: what is left on a closed line is returned in the line's own window. */
describe('KitchenWarehousesTab: materials left on closed lines', () => {
  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(held: readonly string[]) {
    const w = newWorld({ status: 'Produced', runCount: 1, retained: 2, held });
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...lineProviders(w)] });
    const fixture = TestBed.createComponent(KitchenWarehousesTab);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r));
      }
      fixture.detectChanges();
    };
    const click = async (selector: string) => {
      const node = el.querySelector<HTMLElement>(selector)!;
      (node.querySelector('button') ?? node).click();
      await settle();
    };
    await settle();
    return { w, el, click };
  }

  it('«إرجاع للمخزن» opens the line on its filled rows, and the list is read again when it closes', async () => {
    const { w, el, click } = await open(COOK);
    await click('[data-testid="kw-return"]');
    expect(el.querySelectorAll('[role="dialog"]').length).toBe(1);
    expect(el.querySelector('[data-testid="line-step"]')!.getAttribute('data-step')).toBe('return');
    expect(writes(w)).toEqual([]);

    w.retained = 0;
    await click('[data-testid="line-main"]');
    expect(writes(w).map((c) => c.body)).toEqual([{ items: [{ itemId: 'i1', qty: 2 }] }]);
    await click('[data-testid="drawer-close"]');
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(el.querySelector('[data-testid="kw-leftovers"]')!.textContent).toContain('لا مواد متبقية على بنود مغلقة.');
  });

  it('who may not produce sees the list without the button', async () => {
    const { el } = await open(['Kitchen.Production.View']);
    expect(el.querySelector('[data-testid="kw-leftovers"]')!.textContent).toContain('غداء الجمعة');
    expect(el.querySelector('[data-testid="kw-return"]')).toBeNull();
  });
});
