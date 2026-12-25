import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lineProviders, newWorld, writes, type LineWorld } from './line.fixture';
import { LinePurchaseOrderDialog, type PurchaseLineChoice } from './line-purchase-order-dialog';

const where = { warehouseId: 'w1', warehouseNameAr: 'مخزن المطبخ', fundId: 'f1', hint: null };
const LINES: readonly PurchaseLineChoice[] = [
  { id: 'l1', label: 'غداء الجمعة', ...where },
  { id: 'l2', label: 'عشاء السبت', ...where },
];

describe('LinePurchaseOrderDialog: one order for several lines', () => {
  let fixture: ComponentFixture<LinePurchaseOrderDialog>;
  let w: LineWorld;

  beforeEach(async () => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    w = newWorld({ status: 'AwaitingMaterials', toBuy: 3, reply: { 'POST /api/kitchen/production-lines/purchase-order': { purchaseOrderId: 'po1', appended: false, lines: [] } } });
    TestBed.configureTestingModule({ providers: lineProviders(w) });
    fixture = TestBed.createComponent(LinePurchaseOrderDialog);
    fixture.componentRef.setInput('lines', LINES);
    fixture.componentRef.setInput('open', true);
    await settle();
  });
  afterEach(() => TestBed.resetTestingModule());

  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const rows = () => [...el().querySelectorAll('[role="group"][data-item-id]')].map((r) => [...r.querySelector('.row__item')!.children].map((part) => part.textContent!.trim()).join(' '));
  const click = async (node: Element | null | undefined) => {
    (node!.querySelector<HTMLElement>('button') ?? (node as HTMLElement)).click();
    await settle();
  };
  const save = () => click([...el().querySelectorAll('button')].find((b) => b.textContent!.trim() === 'إنشاء أمر الشراء'));

  it('shows what each line lacks under its name, and creates one draft for them', async () => {
    expect(rows()).toEqual(['أرز غداء الجمعة', 'أرز عشاء السبت']);
    let done = 0;
    fixture.componentInstance.done.subscribe(() => done++);
    await save();
    expect(writes(w)).toMatchObject([
      {
        url: '/api/kitchen/production-lines/purchase-order',
        body: { lineIds: ['l1', 'l2'], fundId: 'f1', sendForApproval: false, items: [{ itemId: 'i1', quantity: 3, lineId: 'l1' }, { itemId: 'i1', quantity: 3, lineId: 'l2' }] },
      },
    ]);
    expect([done, fixture.componentInstance.open()]).toEqual([1, false]);
  });

  it('a line can be left out, and one at least is needed', async () => {
    await click(el().querySelector('[data-testid="purchase-more"]'));
    await click(el().querySelector('[data-testid="po-line-l2"]'));
    expect(rows()).toEqual(['أرز']);
    await click(el().querySelector('[data-testid="po-line-l1"]'));
    await save();
    expect(el().querySelector('[role="alert"]')!.textContent).toContain('اختر بندًا واحدًا على الأقل.');
    expect(writes(w)).toEqual([]);
  });
});
