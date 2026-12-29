import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { itemsWorld, type ItemsWorld, MANAGER, refuse, screen, STOREKEEPER, VIEW, words } from '../item.fixture';
import { ItemsListPage } from './items-list';

/** «الأصناف» through the real page, router, stores and HTTP client; only the wire is faked. */
describe('«الأصناف»: the list', () => {
  let world: ItemsWorld;
  let harness: RouterTestingHarness;
  const root = (): HTMLElement => harness.routeNativeElement!;
  const all = (selector: string): HTMLElement[] => [...root().querySelectorAll<HTMLElement>(selector)];
  const at = (id: string): HTMLElement | null => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const url = (): string => decodeURIComponent(TestBed.inject(Router).url);

  beforeEach(() => {
    screen();
    world = itemsWorld();
  });
  afterEach(() => {
    screen();
    TestBed.resetTestingModule();
  });

  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  async function open(held: readonly string[], query = ''): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'items', component: ItemsListPage }]), ...world.providers(held)] });
    harness = await RouterTestingHarness.create(`/items${query}`);
    await settle();
  }
  const press = async (text: string): Promise<void> => {
    const button = all('button').find((b) => words(b) === text);
    if (!button) throw new Error(`no button «${text}» in ${all('button').map(words).join(' | ')}`);
    button.click();
    await settle();
  };
  const field = (label: string): HTMLInputElement => {
    const l = all('label').find((x) => words(x) === label) as HTMLLabelElement | undefined;
    if (!l) throw new Error(`no field «${label}» in ${all('label').map(words).join(' | ')}`);
    return root().querySelector<HTMLInputElement>(`[id="${l.htmlFor}"]`)!;
  };
  const type = async (input: HTMLInputElement, value: string): Promise<void> => {
    input.value = value;
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
    await new Promise((r) => setTimeout(r, 320)); // the search waits for the typing to stop
    await settle();
  };
  /** Waits for what the check asks for, as a person waits for it: a busy computer takes longer. */
  const until = (check: () => void): Promise<void> =>
    vi.waitFor(
      () => {
        harness.detectChanges();
        check();
      },
      { timeout: 10_000, interval: 20 },
    );
  const lists = (): string[] => all('.ams-list__pick').map(words);
  const names = (): string[] => all('.ams-list__rows [data-row-id] .ams-row__name').map(words);
  const cells = (id: string): string[] => all(`.ams-list__rows [data-row-id="${id}"] :is(td, th)`).map(words);

  it('opens on the active items, one row for each, with a ready list for each question', async () => {
    await open(STOREKEEPER);
    expect(lists()).toEqual(['كل الأصناف 3', 'تحت حد الطلب 2', 'أصناف العهدة 1', 'موقوفة 1']);
    expect(names()).toEqual(['أرز مصري', 'زيت طعام', 'كرسي متحرك']);
    await press('تحت حد الطلب 2');
    expect(names()).toEqual(['أرز مصري', 'كرسي متحرك']);
    await press('أصناف العهدة 1');
    expect(names()).toEqual(['كرسي متحرك']);
    await press('موقوفة 1');
    expect(names()).toEqual(['مثقاب كهربائي']);
  });

  it('a row says the balance with its unit, and where the item is under its level; its value is not there', async () => {
    await open(STOREKEEPER);
    expect(all('thead th').map(words)).toEqual(['الصنف', 'القسم', 'الرصيد', 'يحتاج إلى', 'الإجراء']);
    expect(cells('rice')).toEqual(['أرز مصريITM-RICE', 'مواد غذائية', '5 شيكارة', 'المخزن الرئيسي: 5 من 12 ومخزن آخر', 'شراء']);
    // The report leaves a balance of nothing out: it is 0, not unknown.
    expect(cells('oil')).toEqual(['زيت طعامITM-OIL', 'مواد غذائية', '0 شيكارة', '—', '']);
  });

  it('an item with variants is one row that says how many it has, and opens them', async () => {
    await open(STOREKEEPER);
    expect(cells('chair')).toEqual(['كرسي متحركITM-CHAIR · صنف عهدة', 'أجهزة تعويضية', '7 قطعةفي متغيرين', 'متغير واحد تحت حد الطلب', 'شراء']);
    await press('في متغيرين');
    expect(url()).toBe('/items?open=chair&section=variants');
    expect(words(root().querySelector('[role="dialog"] h2'))).toBe('كرسي متحرك');
    expect([...at('item-variants')!.querySelectorAll('.ams-row__name')].map(words)).toEqual(['كرسي متحرك كبير', 'كرسي متحرك صغير']);
  });

  it('finds an item by the name of a variant; on a phone the card shows the balance without opening anything', async () => {
    screen(true);
    await open(STOREKEEPER);
    await type(root().querySelector<HTMLInputElement>('input[type="search"]')!, 'متحرك كبير');
    await until(() => {
      const cards = all('.ams-list__rows [data-row-id]').map(words);
      expect(cards).toHaveLength(1);
      expect(cards[0]).toContain('كرسي متحرك');
      expect(cards[0]).toContain('7 قطعة');
      expect(lists()[0]).toBe('كل الأصناف 1');
    });
    expect(root().querySelector('[role="dialog"]')).toBeNull();
  });

  it("a row opens the item's window at its address, on its balance, and closing it leaves the list's", async () => {
    await open(STOREKEEPER, '?list=low');
    root().querySelector<HTMLElement>('[data-row-id="rice"]')!.click();
    await settle();
    expect(url()).toBe('/items?list=low&open=rice');
    expect(at('item-balances')).not.toBeNull();
    await press('الموردون');
    expect(url()).toBe('/items?list=low&open=rice&section=suppliers');
    root().querySelector<HTMLElement>('[data-testid="drawer-close"]')!.click();
    await settle();
    expect(url()).toBe('/items?list=low');
  });

  it('an item stopped in its window leaves the list at once, and the same button brings it back', async () => {
    await open(MANAGER, '?open=oil');
    await press('إيقاف');
    expect(world.sent()).toEqual(['PUT /api/inventory/items/oil/active {"isActive":false}']);
    expect(names()).not.toContain('زيت طعام');
    expect(lists()[3]).toBe('موقوفة 2');
    await press('إعادة التشغيل');
    expect(world.sent()[1]).toBe('PUT /api/inventory/items/oil/active {"isActive":true}');
    expect(names()).toContain('زيت طعام');
  });

  it('«شراء» on a row writes an order for what is short, only for who may order', async () => {
    await open(STOREKEEPER);
    await press('شراء');
    expect(all('[data-order-item] input[type="number"]').map((i) => (i as HTMLInputElement).value)).toEqual(['7', '4']);
    TestBed.resetTestingModule();
    await open(STOREKEEPER.filter((p) => p !== 'Inventory.PurchaseOrders.Manage'));
    expect(all('button').map(words)).not.toContain('شراء');
    expect(cells('rice')).toHaveLength(4);
  });

  it('«تصفية» narrows by group and by having variants, and the counts follow', async () => {
    await open(STOREKEEPER);
    await press('تصفية');
    await type(field('القسم'), 'aids');
    await until(() => {
      expect(names()).toEqual(['كرسي متحرك']);
      expect(lists()).toEqual(['كل الأصناف 1', 'تحت حد الطلب 1', 'أصناف العهدة 1', 'موقوفة 0']);
    });
    await type(field('القسم'), '');
    await type(field('المتغيرات'), 'plain');
    await until(() => expect(names()).toEqual(['أرز مصري', 'زيت طعام']));
  });

  it('without the right to see balances there is no balance, no shortage and no call for either', async () => {
    await open([VIEW, 'Inventory.Units.View', 'Inventory.Categories.View'], '?list=low');
    expect(lists()).toEqual(['كل الأصناف 3', 'أصناف العهدة 1', 'موقوفة 1']);
    expect(names()).toHaveLength(3);
    expect(all('thead th').map(words)).toEqual(['الصنف', 'القسم', 'وحدة المخزون', 'الحالة']);
    expect(world.calls.filter((c) => c.url.includes('/reports/') || c.params.get('belowMinimum'))).toEqual([]);
  });

  it('«صنف جديد» opens the form, also by its address, and the new item opens in its window', async () => {
    await open(MANAGER, '?new=1');
    expect(at('item-create-dialog')).not.toBeNull();
    world.items.push({ ...world.items[1], id: 'made', nameAr: 'سكر' });
    await type(field('اسم الصنف'), 'سكر');
    await type(field('القسم'), 'food');
    await type(field('وحدة المخزون'), 'kg');
    await press('حفظ');
    expect(url()).toBe('/items?open=made');
    TestBed.resetTestingModule();
    await open(STOREKEEPER);
    expect(all('button').map(words)).not.toContain('صنف جديد');
  });

  it('the old address of the variants of an item opens them', async () => {
    await open(STOREKEEPER, '?template=chair');
    expect(url()).toBe('/items?open=chair&section=variants');
    expect(at('item-variants')).not.toBeNull();
  });

  it('a failed read says so and offers to try again', async () => {
    world.answer = (req) => (req.url === '/api/inventory/items' && req.params.get('kind') ? refuse(500, 'x', 'x') : null);
    await open(STOREKEEPER);
    expect(words(at('items-error'))).toContain('تعذّر تحميل الأصناف.');
    world.answer = () => null;
    await press('إعادة المحاولة');
    expect(names()).toHaveLength(3);
  });
});
