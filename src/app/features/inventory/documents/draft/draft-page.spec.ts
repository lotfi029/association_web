import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leaveGuard } from '@core/router/leave-guard';
import type { DocumentDetail, DocumentPreview } from '@data/inventory/models/document.model';
import { ScopeStore } from '@data/reference/scope.store';
import { BRANCH, DOC_ID, DOC_URL, FAMILY, KEEPER, MAIN, MANAGER, OIL, RICE, VENDOR, detail, documentProviders, effect, line, oil, reader, screen, words } from '../document.fixture';
import { DocumentPage } from '../page/document-page';
import { DraftPage } from './draft-page';

const PAGE = `/inventory/documents/${DOC_ID}`;
const NEW = '/inventory/documents/new';

describe('DraftPage: a document that is typed, as a page', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  const root = (): HTMLElement => harness.routeNativeElement!;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  const page = reader(root, settle);
  const url = (): string => TestBed.inject(Router).url;

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(address: string, held: readonly string[] = KEEPER, d?: DocumentDetail): Promise<void> {
    const leaves = { canDeactivate: [leaveGuard], runGuardsAndResolvers: 'paramsOrQueryParamsChange' as const };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'inventory/documents/new', component: DraftPage, ...leaves },
          { path: 'inventory/documents/:id', component: DocumentPage, ...leaves },
          { path: 'inventory/documents', children: [] },
        ]),
        ...documentProviders(held),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create(address);
    await settle();
    if (d) {
      http.expectOne({ method: 'GET', url: DOC_URL }).flush(d);
      await settle();
    }
    await uoms();
  }
  const uoms = async (): Promise<void> => {
    http.match((r) => r.url.endsWith('/uoms')).forEach((r) => r.flush([]));
    await settle();
  };
  const answerEffect = async (type: string, after: Partial<DocumentPreview> = {}) => {
    const asked = await vi.waitFor(async () => {
      await settle();
      return http.expectOne({ method: 'POST', url: `/api/inventory/${type}/preview` });
    }, { timeout: 10_000, interval: 50 });
    asked.flush(effect(after));
    await settle();
    return asked;
  };

  it('a link brings what is known: the type, who it is for and the warehouse', async () => {
    await open(`${NEW}?type=StockIssue&issueTo=Family&familyId=${FAMILY}&warehouseId=${MAIN}`);
    expect(words(page.byId('record-name'))).toBe('صرف جديد');
    expect(page.byId('record-back')?.getAttribute('href')).toBe('/inventory/documents?tab=si');
    expect(page.field('من مخزن').value).toBe(MAIN);
    expect(words(root())).toContain('سعاد علي');
    expect(page.buttons()).toEqual(expect.arrayContaining(['صرف', 'حفظ كمسودة', 'إلغاء']));
  });

  it('a receipt on a purchase order is filled with what is left of it; its supplier and its warehouse stay those of the order', async () => {
    await open(`${NEW}?type=PurchaseReceipt&receiptKind=Purchase&purchaseOrderId=po1`);
    http.expectOne('/api/inventory/purchase-orders/po1').flush({
      id: 'po1', number: 'PO-2026-0003', supplierId: VENDOR, warehouseId: MAIN, status: 'PartiallyReceived',
      lines: [
        { id: 'l1', productId: RICE, uomId: 'kg', quantity: 100, receivedQuantity: 40, estimatedUnitCost: 12 },
        { id: 'l2', productId: OIL, uomId: 'kg', quantity: 10, receivedQuantity: 10, estimatedUnitCost: 30 },
      ],
    });
    await settle();
    await uoms();
    expect(page.all('ams-entry-row').map((r) => r.getAttribute('aria-label'))).toEqual(['أرز']);
    expect(page.field('الكمية').value).toBe('60');
    expect(page.field('المخزن').disabled).toBe(true);
    const asked = await answerEffect('purchase-receipts');
    expect(asked.request.body.lines).toMatchObject([{ itemId: RICE, qty: 60, rate: 12, purchaseOrderLineId: 'l1' }]);
    await page.press('استلام');
    expect(http.expectOne({ method: 'POST', url: '/api/inventory/purchase-receipts' }).request.body.header).toMatchObject({ purchaseOrderId: 'po1', supplierId: VENDOR, targetWarehouseId: MAIN });
  });

  const draft = (over: Partial<DocumentDetail> = {}): DocumentDetail => detail({}, { lines: [line({ notes: 'من الرف الأول' })], allowedActions: ['edit', 'submit'], ...over });

  it('a saved draft opens as it was typed, and only what is changed is saved before it is finished', async () => {
    await open(`${PAGE}?edit=1`, KEEPER, draft());
    expect(words(page.byId('record-name'))).toBe('تعديل صرف');
    expect(words(root())).toContain('SI-2026-0007');
    expect(page.field('الكمية').value).toBe('2');
    const asked = await answerEffect('stock-issues');
    expect(asked.request.body.lines).toMatchObject([{ itemId: RICE, uomId: 'bag', qty: 2, notes: 'من الرف الأول' }]);
    await page.press('صرف');
    http.expectNone({ method: 'PUT', url: `/api/inventory/stock-issues/${DOC_ID}` });
    http.expectOne(`/api/inventory/stock-issues/${DOC_ID}/submit`).flush({ id: DOC_ID, number: 'SI-2026-0007', status: 'Submitted' });
    await settle();
    expect(url()).toBe(PAGE);
  });

  it('a draft made for a need keeps its family and its items; the warehouse stays open', async () => {
    await open(`${PAGE}?edit=1`, KEEPER, draft({ needs: [{ id: 'n1', number: 'NED-0009', hidden: false }] }));
    expect(words(page.byId('draft-need-locked'))).toContain('صدر من احتياج');
    expect(page.field('الكمية').disabled).toBe(true);
    expect(page.field('من مخزن').disabled).toBe(false);
    expect(page.buttons()).not.toContain('إزالة');
    expect(words(root())).not.toContain('أضف صنفًا');
  });

  it('a link to a type the reader may not create says so, and has nothing to press', async () => {
    await open(`${NEW}?type=OpeningBalance`, KEEPER);
    expect(words(page.byId('draft-not-yours'))).toBe('ليست لديك صلاحية إنشاء هذا النوع من المستندات.');
    expect(page.buttons()).not.toContain('تسجيل الرصيد');
    expect(page.buttons()).not.toContain('حفظ كمسودة');
  });

  it('leaving with something typed asks first', async () => {
    await open(`${NEW}?type=StockIssue`);
    await page.type(page.field('ملاحظات (اختياري)'), 'توزيع');
    await page.press('إلغاء');
    expect(url()).toContain(NEW);
    expect(page.buttons()).toContain('تجاهل التغييرات');
    await page.press('تجاهل التغييرات');
    expect(url()).toBe('/inventory/documents?tab=si');
  });

  it('somebody else changed the draft meanwhile: what is there now is shown, and that is said', async () => {
    await open(`${PAGE}?edit=1`, KEEPER, draft());
    await answerEffect('stock-issues');
    await page.type(page.field('ملاحظات (اختياري)'), 'توزيع');
    await page.press('حفظ كمسودة');
    http.expectOne({ method: 'PUT', url: `/api/inventory/stock-issues/${DOC_ID}` })
      .flush({ type: 'about:blank', title: 'Doc.Stale', status: 409, detail: 'تغيّر المستند.' }, { status: 409, statusText: 'x' });
    await settle();
    http.expectOne({ method: 'GET', url: DOC_URL }).flush(draft({ version: '15', lines: [line({ qty: 3 })] }));
    await settle();
    expect(page.field('الكمية').value).toBe('3');
    expect(words(page.byId('draft-error'))).toBe('غيّر شخص آخر هذه المسودة، وهذا ما فيها الآن. راجعها ثم احفظ.');
  });

  describe('a count', () => {
    const COUNTS = '/api/inventory/stock-adjustments';
    const count = (over: Partial<DocumentDetail> = {}): DocumentDetail =>
      detail(
        { docType: 'StockAdjustment', number: 'SA-2026-0003', sourceWarehouseId: null, targetWarehouseId: MAIN, issueTo: null, familyId: null, reason: 'جرد سنوي' },
        { lines: [oil({ systemQty: 14, countedQty: 12 })], allowedActions: ['edit', 'submit'], ...over },
      );

    it('a link brings its warehouse and its reason', async () => {
      await open(`${NEW}?type=StockAdjustment&warehouseId=${MAIN}&reason=${encodeURIComponent('تالف')}`, MANAGER);
      expect(words(page.byId('record-name'))).toBe('تسوية جديدة');
      expect(page.field('المخزن').value).toBe(MAIN);
      expect(page.field('السبب').value).toBe('تالف');
    });

    it('the balance moved since the draft was saved: the row says what it was, and finishing saves the new difference first', async () => {
      await open(`${PAGE}?edit=1`, MANAGER, count());
      expect(words(page.byId('record-name'))).toBe('تعديل تسوية');
      expect(page.field('السبب').value).toBe('جرد سنوي');
      expect(words(root().querySelector('ams-entry-row'))).toContain('الرصيد 14 كجم');
      await answerEffect('stock-adjustments', { rows: [], lineBalances: [{ lineNo: 1, qty: 13 }] });
      const row = words(root().querySelector('ams-entry-row'));
      expect(row).toContain('الرصيد 13 كجم');
      expect(row).toContain('الفرق -1 كجم');
      expect(row).toContain('كان الرصيد 14 كجم عند حفظ المسودة');

      await page.press('تسوية');
      http.expectOne({ method: 'PUT', url: `${COUNTS}/${DOC_ID}` }).flush(null, { headers: { ETag: '"12"' } });
      await settle();
      http.expectOne({ method: 'PUT', url: `${COUNTS}/${DOC_ID}/lines` }).flush(null, { headers: { ETag: '"13"' } });
      await settle();
      http.expectOne({ method: 'GET', url: DOC_URL }).flush(count({ version: '13', lines: [oil({ systemQty: 13, countedQty: 12 })] }));
      await settle();
      http.expectOne(`${COUNTS}/${DOC_ID}/submit`).flush({ id: DOC_ID, number: 'SA-2026-0003', status: 'Submitted' });
      await settle();
      expect(url()).toBe(PAGE);
    });
  });

  // association_docs#324: after a link or a reload the page is there before the reader's warehouses are.
  describe('the warehouse chosen at the top, when its answer comes late', () => {
    const own = (id: string, nameAr: string) => ({ id, code: null, nameAr, isActive: true, canOperate: true, isKitchenStore: false });
    const BOTH = [own(MAIN, 'المخزن الرئيسي'), own(BRANCH, 'مخزن الفرع')];
    const mine = () => http.expectOne('/api/inventory/warehouses/mine');
    const arrive = async (warehouses = BOTH): Promise<void> => {
      mine().flush({ hasAll: true, canOperateAll: true, warehouses });
      await settle();
    };
    const late = async (address: string, held = KEEPER, d?: DocumentDetail): Promise<void> => {
      TestBed.overrideProvider(ScopeStore, { useFactory: () => new ScopeStore(), deps: [] });
      await open(address, held, d);
    };

    it('the document starts once it is known, and has it', async () => {
      localStorage.setItem('ams.scope.warehouse.e1', MAIN);
      await late(`${NEW}?type=StockIssue`);
      expect(page.buttons()).not.toContain('حفظ كمسودة');
      await arrive();
      expect(page.field('من مخزن').value).toBe(MAIN);
      await page.press('إلغاء');
      expect(url()).toBe('/inventory/documents?tab=si');
    });

    it('a transfer between the only two warehouses has both, and nothing was typed', async () => {
      localStorage.setItem('ams.scope.warehouse.e1', MAIN);
      await late(`${NEW}?type=StockTransfer`);
      await arrive();
      expect([page.field('من مخزن').value, page.field('إلى مخزن').value]).toEqual([MAIN, BRANCH]);
      await page.press('إلغاء');
      expect(url()).toBe('/inventory/documents?tab=st');
    });

    describe('their read failed', () => {
      const fail = async (): Promise<void> => {
        mine().flush(null, { status: 500, statusText: 'x' });
        await settle();
      };

      it('the form opens and says so, as its window does', async () => {
        await late(`${NEW}?type=StockIssue`);
        await fail();
        expect(page.field('من مخزن').value).toBe('');
        await fail(); // the form asks once more by itself
        expect(words(root())).toContain('تعذّر تحميل المخازن');
        expect(page.buttons()).toContain('حفظ كمسودة');
      });

      it('they come after all: what was typed stays', async () => {
        await late(`${NEW}?type=StockIssue`);
        await fail();
        await page.type(page.field('ملاحظات (اختياري)'), 'توزيع');
        await arrive();
        expect(page.field('ملاحظات (اختياري)').value).toBe('توزيع');
      });

      it('they come after all, and there is one: it is filled, and nothing was typed', async () => {
        await late(`${NEW}?type=StockIssue`);
        await fail();
        await arrive([BOTH[0]]);
        expect(page.field('من مخزن').value).toBe(MAIN);
        await page.press('إلغاء');
        expect(url()).toBe('/inventory/documents?tab=si');
      });
    });

    it('a saved draft and a return do not wait for it', async () => {
      await late(`${PAGE}?edit=1`, KEEPER, draft());
      expect(page.field('الكمية').value).toBe('2');
      TestBed.resetTestingModule();
      await late(`${NEW}?returnOf=${DOC_ID}`, KEEPER, detail({ status: 'Submitted' }, { allowedActions: ['return'] }));
      expect(page.byId('draft-return-of')).not.toBeNull();
      mine();
    });
  });
});
