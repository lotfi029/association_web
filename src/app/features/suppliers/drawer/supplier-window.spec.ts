import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SuppliersListPage } from '../list/suppliers-list';
import { MANAGER, screen, SPONSORSHIPS, STOREKEEPER, suppliersWorld, type SuppliersWorld, words } from '../supplier.fixture';

@Component({ selector: 'app-elsewhere', template: 'صفحة أخرى' })
class Elsewhere {}

/** One supplier, opened over its list through the real page, router, stores and HTTP client; only the wire is faked. */
describe("a supplier's window", () => {
  let world: SuppliersWorld;
  let harness: RouterTestingHarness;
  const root = (): HTMLElement => harness.routeNativeElement!;
  const windowOf = (): HTMLElement => [...root().querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1)!;
  const all = (selector: string): HTMLElement[] => [...windowOf().querySelectorAll<HTMLElement>(selector)];
  const at = (id: string): HTMLElement | null => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const url = (): string => decodeURIComponent(TestBed.inject(Router).url);
  const tabs = (): string[] => all('[role="tab"]').map(words);
  const buttons = (): string[] => all('button').map(words).filter(Boolean);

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
  async function open(held: readonly string[], query: string): Promise<void> {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'suppliers', component: SuppliersListPage }, { path: '**', component: Elsewhere }]), ...world.providers(held)],
    });
    harness = await RouterTestingHarness.create(`/suppliers${query}`);
    await settle();
  }
  const press = async (text: string): Promise<void> => {
    const button = all('button').find((b) => words(b) === text);
    if (!button) throw new Error(`no button «${text}» in ${buttons().join(' | ')}`);
    button.click();
    await settle();
  };

  it('opens on the orders that wait from it, then who to call; «أوامر الشراء» has every order', async () => {
    await open(STOREKEEPER, '?open=valley');
    expect(all('[data-testid="supplier-waiting"] .ams-row__name').map(words)).toEqual(['PO-2026-0009', 'PO-2026-0008']);
    expect(all('[data-testid="supplier-facts"] > *').map(words)).toEqual([
      'الهاتف', '010 0123-4501', 'مسؤول التواصل', 'حسام فتحي', 'البريد', 'valley@example.org', 'العنوان', 'شارع النيل', 'الرقم الضريبي', '123-456', 'ملاحظات', 'التوريد صباحًا',
    ]);
    await press('أوامر الشراء');
    expect(all('[data-testid="supplier-orders"] .ams-row__name').map(words)).toEqual(['PO-2026-0009', 'PO-2026-0008', 'PO-2026-0007']);
    expect(all('[data-testid="supplier-orders"] a')[0].getAttribute('href')).toBe('/inventory/purchase-orders/0009');
  });

  it('shows only the tabs the person may read', async () => {
    await open([...STOREKEEPER, 'Finance.Transactions.View'], '?open=valley');
    expect(tabs()).toEqual(['الآن', 'الأصناف', 'أوامر الشراء', 'الاستلامات', 'المستندات المالية']);
    TestBed.resetTestingModule();
    world.calls.length = 0;
    await open(SPONSORSHIPS, '?open=valley&section=orders');
    expect(all('[role="tab"]').map(words).slice(1)).toEqual([]);
    expect(at('supplier-facts')).not.toBeNull();
    expect(world.calls.filter((c) => c.url.startsWith('/api/inventory'))).toEqual([]);
  });

  it('a stop happens at once, the same button undoes it, and the list behind follows', async () => {
    await open(MANAGER, '?open=nour&list=off');
    await press('إيقاف');
    expect(world.sent()).toEqual(['PUT /api/suppliers/nour/active {"isActive":false}']);
    expect(words(windowOf())).toContain('موقوف');
    expect([...root().querySelectorAll('.ams-list__pick')].map(words)).toEqual(['الكل 4', 'موقوفون 2']);
    await press('إعادة التشغيل');
    expect(world.sent()[1]).toBe('PUT /api/suppliers/nour/active {"isActive":true}');
    await until(() => expect([...root().querySelectorAll('.ams-list__pick')].map(words)).toEqual(['الكل 4', 'موقوفون 1']));
    expect(buttons()).toContain('إيقاف');
    expect(url()).toBe('/suppliers?open=nour&list=off');
  });

  const sold = (): string[] => all('[data-testid="supplier-items"] .ams-row__name').map(words);

  it('what it sells: the items it is preferred for first; one more is linked, made preferred, and unlinked after a question', async () => {
    await open(MANAGER, '?open=valley&section=items');
    expect(sold()).toEqual(['زيت طعام', 'أرز مصري']);
    await press('جعله المفضّل');
    expect(world.sent()).toEqual(['PUT /api/supplier-products/l1/preferred {}']);
    await press('ربط صنف');
    await press('ربط');
    expect(words(windowOf())).toContain('اختر الصنف أولًا.');
    const search = windowOf().querySelector<HTMLInputElement>('.ams-entity-picker__input')!;
    search.dispatchEvent(new Event('focus'));
    search.value = 'سكر';
    search.dispatchEvent(new Event('input'));
    await settle();
    all('[role="option"]').find((o) => words(o) === 'سكر')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await settle();
    await press('ربط');
    expect(world.sent()[1]).toBe('POST /api/supplier-products {"supplierId":"valley","productId":"sugar","supplierSku":null,"lastKnownUnitValue":null,"notes":null}');
    await until(() => expect(sold()).toContain('سكر'));
    const unlinkRice = all('[data-testid="supplier-items"] [data-row-id="l1"] button').find((b) => words(b) === 'فك الربط')!;
    unlinkRice.click();
    await settle();
    expect(world.sent()).toHaveLength(2);
    await press('فك الربط');
    expect(world.sent()[2]).toBe('DELETE /api/supplier-products/l1 null');
    await until(() => expect(sold()).toEqual(['زيت طعام', 'سكر']));
  });

  const heads = (): string[] => all('[data-testid="supplier-items"] thead th').map(words);

  it('the last price of each item it sells, «—» for one with none; no column for a person who is not sent any', async () => {
    await open(MANAGER, '?open=valley&section=items');
    expect(heads()).toContain('آخر سعر');
    const said = words(at('supplier-items'));
    expect(said).toContain('12.50 ج.م.');
    expect(said).toContain('—');
    TestBed.resetTestingModule();
    // As the API sends them without `Inventory.Reports.View`.
    world.links = world.links.map((l) => ({ ...l, lastKnownUnitValue: null }));
    await open(MANAGER.filter((p) => p !== 'Inventory.Reports.View'), '?open=valley&section=items');
    expect(sold()).toEqual(['زيت طعام', 'أرز مصري']);
    expect(heads()).not.toContain('آخر سعر');
    expect(buttons()).toEqual(expect.arrayContaining(['ربط صنف', 'جعله المفضّل', 'فك الربط']));
  });

  it('who may only read what it sells has no button there', async () => {
    await open(STOREKEEPER, '?open=valley&section=items');
    expect(sold()).toHaveLength(2);
    expect(buttons().filter((b) => ['ربط صنف', 'فك الربط', 'جعله المفضّل', 'إيقاف', 'تعديل'].includes(b))).toEqual([]);
  });

  it("a donor's old link opens the sponsor's page; a vendor of a type the association added stays here", async () => {
    await open(MANAGER, '?open=donor');
    await until(() => expect(url()).toBe('/sponsors/donor'));
    TestBed.resetTestingModule();
    await open(MANAGER, '?open=baraka');
    expect(url()).toBe('/suppliers?open=baraka');
    expect(words(windowOf())).toContain('مورد محلي');
  });
});
