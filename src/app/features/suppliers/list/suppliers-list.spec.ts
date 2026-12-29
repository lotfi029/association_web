import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MANAGER, refuse, screen, SPONSORSHIPS, STOREKEEPER, suppliersWorld, type SuppliersWorld, words } from '../supplier.fixture';
import { SuppliersListPage } from './suppliers-list';

@Component({ selector: 'app-elsewhere', template: 'صفحة أخرى' })
class Elsewhere {}

/** «الموردون» through the real page, router, stores and HTTP client; only the wire is faked. */
describe('«الموردون»: the list', () => {
  let world: SuppliersWorld;
  let harness: RouterTestingHarness;
  const root = (): HTMLElement => harness.routeNativeElement!;
  const all = (selector: string): HTMLElement[] => [...root().querySelectorAll<HTMLElement>(selector)];
  const url = (): string => decodeURIComponent(TestBed.inject(Router).url);

  beforeEach(() => {
    screen();
    world = suppliersWorld();
  });
  afterEach(() => {
    screen();
    TestBed.resetTestingModule();
  });

  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  /** Waits for what the check asks for, as a person waits for it: a busy computer takes longer. */
  const until = (check: () => void): Promise<void> =>
    vi.waitFor(
      () => {
        harness.detectChanges();
        check();
      },
      { timeout: 4000, interval: 20 },
    );
  async function open(held: readonly string[], query = ''): Promise<void> {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'suppliers', component: SuppliersListPage }, { path: '**', component: Elsewhere }]), ...world.providers(held)],
    });
    harness = await RouterTestingHarness.create(`/suppliers${query}`);
    await settle();
  }
  const press = async (text: string): Promise<void> => {
    const button = all('button').find((b) => words(b) === text);
    if (!button) throw new Error(`no button «${text}» in ${all('button').map(words).join(' | ')}`);
    button.click();
    await settle();
  };
  const type = async (value: string): Promise<void> => {
    const input = root().querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  };
  const lists = (): string[] => all('.ams-list__pick').map(words);
  const names = (): string[] => all('.ams-list__rows [data-row-id] .ams-row__name').map(words);

  it('shows the vendors only, the stopped ones in «الكل» too, and «موقوفون» by themselves', async () => {
    await open(MANAGER);
    expect(lists()).toEqual(['الكل 4', 'موقوفون 1']);
    expect(names()).toEqual(['شركة الوادي للأغذية', 'مؤسسة البركة', 'مكتبة النور', 'مؤسسة الأمل']);
    await press('موقوفون 1');
    expect(url()).toBe('/suppliers?list=off');
    await until(() => expect(names()).toEqual(['مؤسسة الأمل']));
  });

  it('finds a vendor by name or phone, from the address too; the counts follow, and an empty search offers the rest', async () => {
    await open(MANAGER, '?q=الوادي');
    expect(names()).toEqual(['شركة الوادي للأغذية']);
    expect(lists()).toEqual(['الكل 1', 'موقوفون 0']);
    await type('01001234502');
    await until(() => expect(names()).toEqual(['مؤسسة البركة']));
    expect(url()).toBe('/suppliers?q=01001234502');
    // A donor's own phone finds nobody here, and the page does not speak of donors.
    await type('01001234509');
    await until(() => expect(words(root().querySelector('[data-testid="suppliers-none"]'))).toBe('لا يوجد مورد بهذا البحث.عرض الكل'));
    await press('عرض الكل');
    await until(() => expect(names()).toHaveLength(4));
    expect(url()).toBe('/suppliers');
  });

  it('the last column says how many orders wait for receipt, read once for the page, and opens them', async () => {
    await open(STOREKEEPER);
    const last = (id: string): string => words(all(`[data-row-id="${id}"] > *`).at(-1));
    expect(words(all('thead th').at(-1))).toBe('يحتاج إلى');
    expect(['valley', 'baraka', 'nour'].map(last)).toEqual(['أمران ينتظران الاستلام', 'أمر ينتظر الاستلام', 'لا شيء']);
    const asked = world.asked('GET /api/inventory/purchase-orders/awaiting-by-supplier');
    expect(asked.map((r) => r.params.getAll('supplierIds'))).toEqual([['valley', 'baraka', 'nour', 'amal']]);
    await press('أمران ينتظران الاستلام');
    expect(url()).toBe('/inventory/purchase-orders?supplierId=valley&list=waiting');
  });

  it('a row says who to call and how many items the supplier sells', async () => {
    await open(STOREKEEPER);
    expect(all('thead th').map(words)).toEqual(['المورد', 'الهاتف', 'أصنافه', 'الحالة', 'يحتاج إلى']);
    expect(all('[data-row-id="valley"] > *').map(words).slice(0, 4)).toEqual(['شركة الوادي للأغذيةحسام فتحي', '010 0123-4501', '2', 'نشط']);
    expect(root().querySelector('[data-row-id="valley"] a')?.getAttribute('href')).toBe('tel:01001234501');
    expect(words(all('[data-row-id="amal"] > *')[3])).toBe('موقوف');
  });

  it("a row opens the supplier's window at its address, on «الآن», and closing it leaves the list's", async () => {
    await open(STOREKEEPER, '?q=الوادي');
    all('[data-row-id="valley"]')[0].click();
    await settle();
    expect(url()).toBe('/suppliers?q=الوادي&open=valley');
    expect(words(root().querySelector('[role="dialog"] h2'))).toBe('شركة الوادي للأغذية');
    await press('الأصناف');
    expect(url()).toBe('/suppliers?q=الوادي&open=valley&section=items');
    root().querySelector<HTMLElement>('[data-testid="drawer-close"]')!.click();
    await settle();
    expect(url()).toBe('/suppliers?q=الوادي');
  });

  it('a count that did not come reads «—», not nothing; without the orders permission it is neither shown nor asked for', async () => {
    world.answer = (req) => (req.url.endsWith('/awaiting-by-supplier') ? refuse(500, 'Server', 'تعذّر') : null);
    await open(STOREKEEPER);
    expect(names()).toHaveLength(4);
    expect(words(all('[data-row-id="valley"] > *').at(-1))).toBe('—');
    TestBed.resetTestingModule();
    world.calls.length = 0;
    await open(SPONSORSHIPS);
    expect(all('thead th').map(words)).toEqual(['المورد', 'الهاتف', 'الحالة']);
    expect(world.asked('GET /api/inventory/purchase-orders/awaiting-by-supplier')).toEqual([]);
  });
});
