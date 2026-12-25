import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';
import { COOK, MANAGER, lineProviders, newWorld, type LineWorld } from './line.fixture';
import { KitchenPurchaseRows, type PurchaseFill, type PurchaseTarget } from './purchase-rows';

const RICE: PurchaseFill = { itemId: 'i1', nameAr: 'أرز', quantity: 50, unitPrice: 30, lineId: 'l1' };
const OIL: PurchaseFill = { itemId: 'i2', nameAr: 'زيت', quantity: 2, unitPrice: null, lineId: 'l1' };
const LINE: PurchaseTarget = { lineId: 'l1', warehouseId: 'w1', warehouseNameAr: 'مخزن المطبخ', fundId: 'f1' };

/** association_docs#91: the rows of a purchase, for a line's «الآن» and a new line (#93). */
describe('KitchenPurchaseRows', () => {
  let fixture: ComponentFixture<KitchenPurchaseRows>;
  let w: LineWorld;
  afterEach(() => TestBed.resetTestingModule());

  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  async function show(items: readonly PurchaseFill[], over: { target?: PurchaseTarget; world?: Partial<LineWorld> } = {}): Promise<void> {
    w = newWorld(over.world);
    TestBed.configureTestingModule({ providers: lineProviders(w) });
    fixture = TestBed.createComponent(KitchenPurchaseRows);
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('target', over.target ?? LINE);
    await settle();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
  const names = () => [...el().querySelectorAll('[role="group"]')].map((r) => r.getAttribute('aria-label'));
  const row = (name: string) => el().querySelector<HTMLElement>(`[role="group"][aria-label="${name}"]`)!;
  const control = (label: string, root: HTMLElement = el()) => {
    const found = [...root.querySelectorAll('label')].find((l) => text(l) === label);
    return found ? root.querySelector<HTMLInputElement>(`#${found.getAttribute('for')}`) : null;
  };
  const type = async (input: HTMLInputElement | null, value: string) => {
    input!.value = value;
    input!.dispatchEvent(new Event(input!.tagName === 'SELECT' ? 'change' : 'input'));
    await settle();
  };
  const click = async (node: HTMLElement) => {
    (node.querySelector('button') ?? node).click();
    await settle();
  };
  const read = () => {
    const entry = fixture.componentInstance.read();
    fixture.detectChanges();
    return entry;
  };
  const addSalt = async () => {
    const search = el().querySelector<HTMLInputElement>('[data-testid="purchase-add"] input')!;
    search.dispatchEvent(new Event('focus'));
    search.value = 'ملح';
    search.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 350));
    await settle();
    el().querySelector('[role="option"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    await settle();
  };

  it('reads what it was filled with, ready to send and to start', async () => {
    await show([RICE, OIL]);
    expect(read()).toEqual({
      fundId: 'f1', supplierId: null, purchaseOrderId: null, requestedDeliveryDate: null, notes: null, sendForApproval: true,
      items: [
        { itemId: 'i1', quantity: 50, uomId: null, unitPrice: 30, lineId: 'l1' },
        { itemId: 'i2', quantity: 2, uomId: null, unitPrice: null, lineId: 'l1' },
      ],
    });
  });

  it('in another unit, what was filled stays the same amount at the same price', async () => {
    await show([RICE]);
    await type(control('الوحدة', row('أرز')), 'bag');
    expect(read()!.items).toEqual([{ itemId: 'i1', quantity: 2, uomId: 'bag', unitPrice: 750, lineId: 'l1' }]);
    await type(control('الكمية', row('أرز')), '3');
    expect(read()!.items[0]).toMatchObject({ quantity: 3, uomId: 'bag' });
  });

  describe('the price has two decimals, as the order keeps it', () => {
    const PRICE = 'سعر الوحدة (اختياري)';
    const SMALL = 'السعر أقل من 0.01 ج.م. اكتبه، أو اتركه فارغًا.';
    const filled = (name = 'أرز') => control(PRICE, row(name))!.value;

    it.each([
      [30, '30'],
      [12.345, '12.35'],
      [0.01, '0.01'],
      [0.007, '0.01'],
    ])('%s is filled in as %s', async (unitPrice, shown) => {
      await show([{ ...RICE, unitPrice }]);
      expect(filled()).toBe(shown);
      expect(text(row('أرز'))).not.toContain(SMALL);
      expect(read()!.items[0].unitPrice).toBe(Number(shown));
    });

    it('one that would round to 0 is left empty, said in its own row, and never sent as 0', async () => {
      await show([{ ...RICE, unitPrice: 0.004 }, OIL]);
      expect(filled()).toBe('');
      expect(text(row('أرز'))).toContain(SMALL);
      // Read with the field, and only where it is so: زيت has no known price.
      const hint = control(PRICE, row('أرز'))!.getAttribute('aria-describedby')!;
      expect(text(el().querySelector(`#${hint}`))).toBe(SMALL);
      expect(text(row('زيت'))).not.toContain(SMALL);
      expect(read()!.items.map((i) => i.unitPrice)).toEqual([null, null]);

      await type(control(PRICE, row('أرز')), '0.01');
      expect(text(row('أرز'))).not.toContain(SMALL);
      expect(read()!.items[0].unitPrice).toBe(0.01);
    });

    it('follows the unit: too small for a kilo, two decimals for a bag', async () => {
      await show([{ ...RICE, unitPrice: 0.0033 }]);
      expect([filled(), text(row('أرز'))!.includes(SMALL)]).toEqual(['', true]);
      await type(control('الوحدة', row('أرز')), 'bag');
      expect([filled(), text(row('أرز'))!.includes(SMALL)]).toEqual(['0.08', false]);
      expect(read()!.items[0]).toMatchObject({ uomId: 'bag', unitPrice: 0.08 });
    });

    it('a typed one with more is refused in its own row, in words, and is taken once corrected', async () => {
      await show([RICE, OIL]);
      for (const typed of ['12.345', '0.004']) {
        await type(control(PRICE, row('زيت')), typed);
        expect(read(), typed).toBeNull();
        expect(text(row('زيت').querySelector('[role="alert"]')), typed).toBe('اكتب سعر «زيت» برقمين بعد العلامة العشرية على الأكثر.');
        expect(control(PRICE, row('زيت'))!.getAttribute('aria-invalid')).toBe('true');
        expect(row('أرز').querySelector('[role="alert"]')).toBeNull();
      }
      await type(control(PRICE, row('زيت')), '12.35');
      expect(el().querySelector('[role="alert"]')).toBeNull();
      expect(read()!.items[1].unitPrice).toBe(12.35);
    });

    it('prices whose hundredths are not exact in binary are two decimals too', async () => {
      await show([RICE]);
      for (const typed of ['19.99', '4.35', '1.15']) {
        await type(control(PRICE, row('أرز')), typed);
        expect(read()?.items[0].unitPrice, typed).toBe(Number(typed));
      }
    });
  });

  it('a row can be removed, and an item added for the same line', async () => {
    await show([RICE, OIL]);
    await click(el().querySelector<HTMLElement>('[aria-label="إزالة زيت"]')!);
    await addSalt();
    expect(names()).toEqual(['أرز', 'ملح']);
    expect(read()).toBeNull();
    expect(text(el().querySelector('[role="alert"]'))).toBe('أدخل كمية «ملح» أكبر من صفر.');
    expect(control('الكمية', row('ملح'))!.getAttribute('aria-invalid')).toBe('true');
    await type(control('الكمية', row('ملح')), '1.5');
    expect(el().querySelector('[role="alert"]')).toBeNull();
    expect(read()!.items.map((i) => [i.itemId, i.quantity, i.lineId])).toEqual([['i1', 50, 'l1'], ['i3', 1.5, 'l1']]);
  });

  describe('looking for an item', () => {
    const FIND = '/api/kitchen/lookups/products';
    const found = () => [...el().querySelectorAll('[role="option"]')].map((o) => text(o));
    const look = async (word: string) => {
      const box = el().querySelector<HTMLInputElement>('[data-testid="purchase-add"] input')!;
      box.dispatchEvent(new Event('focus'));
      await type(box, word);
      await new Promise((r) => setTimeout(r, 320));
      await settle();
    };
    const named = (nameAr: string) => [{ id: nameAr, sku: 'X', nameAr, unitNameAr: 'كجم', allowsFractions: true, isActive: true, stockUomId: 'kg', isTemplate: false }];

    it('a slow answer replaces neither a later one nor a cleared list', async () => {
      const slow = new Subject<void>();
      await show([RICE], { world: { read: { [FIND]: (params) => named(params.get('search')!) }, hold: { [`GET ${FIND}`]: slow } } });
      await look('مل');
      w.hold = {};
      await look('ملح');
      expect(found()).toEqual(['ملح (كجم)']);
      slow.next();
      await settle();
      expect(found()).toEqual(['ملح (كجم)']);

      w.hold = { [`GET ${FIND}`]: slow };
      await look('زيت');
      await look('');
      slow.next();
      await settle();
      expect(found()).toEqual([]);
    });

    it('a failed search is said in words, not as «لا نتائج»', async () => {
      await show([RICE], { world: { refuse: { [`GET ${FIND}`]: 'x' } } });
      await look('ملح');
      expect(text(el().querySelector('[role="listbox"]'))).toContain('تعذّر البحث');
      expect(text(el().querySelector('[role="listbox"]'))).not.toContain('لا نتائج');
    });
  });

  it('follows its host while a row is untouched, and keeps what was typed or removed', async () => {
    await show([RICE, OIL]);
    await type(control('الكمية', row('أرز')), '40');
    fixture.componentRef.setInput('items', [{ ...RICE, quantity: 60 }, { ...OIL, quantity: 4 }]);
    await settle();
    expect([control('الكمية', row('أرز'))!.value, control('الكمية', row('زيت'))!.value]).toEqual(['40', '4']);
    fixture.componentInstance.reset();
    await settle();
    expect(control('الكمية', row('أرز'))!.value).toBe('60');
    expect(fixture.componentInstance.dirty()).toBe(false);
  });

  it('needs one item at least', async () => {
    await show([]);
    expect(text(el())).toContain('لا ينقص البند شيء');
    expect(read()).toBeNull();
    expect(text(el().querySelector('[role="alert"]'))).toBe('أضف صنفًا واحدًا على الأقل.');
  });

  it('serves a line that does not exist yet: its items name no line, and the order follows the chosen fund', async () => {
    await show([{ ...RICE, lineId: null }], { target: { lineId: null, warehouseId: 'w1', warehouseNameAr: 'مخزن المطبخ', fundId: 'f2' } });
    expect(read()).toMatchObject({ fundId: 'f2', items: [{ itemId: 'i1', lineId: null }] });
  });

  it('keeps the rest under «المزيد من التفاصيل»: fund, delivery date, notes and the drafts of the same warehouse', async () => {
    await show([RICE], { world: { drafts: [{ id: 'po7', number: 'PO_7', supplierId: null, supplierNameAr: null, orderedQuantity: 1 }] } });
    expect(control('الصندوق')).toBeNull();
    await click(el().querySelector<HTMLElement>('[data-testid="purchase-more"]')!);
    expect(text(el())).toContain('مخزن المطبخ');
    await type(control('الصندوق'), 'f2');
    await type(control('ملاحظات (اختياري)'), ' عاجل ');
    expect(read()).toMatchObject({ fundId: 'f2', notes: 'عاجل', sendForApproval: true });
    // A draft keeps its own fund and notes, and is not started with what others put in it.
    await type(control('أمر الشراء'), 'po7');
    expect([control('الصندوق'), control('ملاحظات (اختياري)')]).toEqual([null, null]);
    expect(fixture.componentInstance.draft()?.id).toBe('po7');
    expect(read()).toMatchObject({ purchaseOrderId: 'po7', sendForApproval: false });
  });

  it('asks for nothing its reader may not read', async () => {
    const units = '/api/inventory/items/i1/uoms';
    for (const [held, asks] of [[COOK, true], [MANAGER, true], [['Kitchen.Production.View', 'Kitchen.MaterialRequests.Submit'], false]] as const) {
      await show([RICE], { world: { held } });
      expect(w.calls.some((c) => c.url === units)).toBe(asks);
      TestBed.resetTestingModule();
    }
  });
});
