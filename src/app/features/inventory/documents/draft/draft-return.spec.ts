import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leaveGuard } from '@core/router/leave-guard';
import type { DocumentDetail, DocumentPreview } from '@data/inventory/models/document.model';
import { CHAIR, DOC_ID, DOC_URL, KEEPER, MAIN, OIL, RICE, VENDOR, detail, documentProviders, effect, effectRow, line, oil, reader, refusal, screen, words } from '../document.fixture';
import { DocumentPage } from '../page/document-page';
import { DraftPage } from './draft-page';

const BACK = '0193a000-0000-7000-8000-000000000239';
const BACK_URL = `/api/inventory/documents/${BACK}`;
const ISSUES = '/api/inventory/stock-issues';
const NEW = `/inventory/documents/new?returnOf=${DOC_ID}`;
const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** 50 kg of rice (2 bags) and 12 of oil went to a family; 20 kg of the rice came back already. */
const issue = (over: Partial<DocumentDetail> = {}): DocumentDetail =>
  detail({ status: 'Submitted' }, { lines: [line({ leftToReturn: 30 }), oil({ leftToReturn: 12 })], allowedActions: ['cancel', 'return'], ...over });
/** The return as it is saved, with what `lines` say. */
const saved = (lines: DocumentDetail['lines'], over: Partial<DocumentDetail> = {}): DocumentDetail =>
  detail(
    { id: BACK, number: 'SI-2026-0008', isReturn: true, returnAgainstId: DOC_ID, sourceWarehouseId: null, targetWarehouseId: MAIN, issueTo: null },
    { lines, allowedActions: ['edit', 'delete', 'submit'], version: '21', ...over },
  );

describe('a return, filled from its original', () => {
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

  async function open(address: string, ...answers: readonly (readonly [string, DocumentDetail])[]): Promise<void> {
    const leaves = { canDeactivate: [leaveGuard], runGuardsAndResolvers: 'paramsOrQueryParamsChange' as const };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'inventory/documents/new', component: DraftPage, ...leaves },
          { path: 'inventory/documents/:id', component: DocumentPage, ...leaves },
          { path: 'inventory/documents', children: [] },
        ]),
        ...documentProviders(KEEPER),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create(address);
    await settle();
    for (const [at, d] of answers) {
      http.expectOne({ method: 'GET', url: at }).flush(d);
      await settle();
    }
    http.match((r) => r.url.endsWith('/uoms')).forEach((r) => r.flush([]));
    await settle();
  }
  async function answerEffect(route = ISSUES, after: Partial<DocumentPreview> = {}): Promise<TestRequest> {
    const asked = await vi.waitFor(async () => {
      await settle();
      return http.expectOne({ method: 'POST', url: `${route}/preview` });
    }, { timeout: 10_000, interval: 50 });
    asked.flush(effect(after));
    await settle();
    return asked;
  }
  const names = (): (string | null)[] => page.all('ams-entry-row').map((r) => r.getAttribute('aria-label'));
  const row = (name: string): string => words(page.all<HTMLElement>('ams-entry-row').find((r) => r.getAttribute('aria-label') === name)?.closest('[data-line]'));

  it('has a row for each item with what is left of it; what stays blank is not returned', async () => {
    await open(NEW, [DOC_URL, issue()]);
    expect(words(page.byId('record-name'))).toBe('مرتجع صرف جديد');
    expect(words(page.byId('draft-return-of'))).toBe('مرتجع من سعاد علي على المستند SI-2026-0007. تعود الأصناف إلى المخزن الرئيسي.');
    expect(words(root())).not.toContain('صرف لأسرة أو استخدام داخلي');
    expect(names()).toEqual(['أرز', 'زيت']);
    expect([0, 1].map((n) => page.field('الكمية', n).value)).toEqual(['', '']);
    expect(row('أرز')).toContain('الباقي 30 كجم');
    expect(page.buttons()).not.toContain('إزالة');
    expect(words(root())).not.toContain('أضف صنفًا');
    expect(words(root())).not.toMatch(GUID);

    await page.type(page.field('الكمية', 0), '10');
    const asked = await answerEffect(ISSUES, { rows: [effectRow({ qtyBefore: 70, qtyChange: 10, qtyAfter: 80 })] });
    expect(asked.request.body.returnAgainstId).toBe(DOC_ID);
    expect(asked.request.body.lines).toMatchObject([{ itemId: RICE, qty: 10, returnAgainstLineId: 'line-1' }]);
    expect(page.table('doc-effect')[1].slice(0, 5)).toEqual(['أرز', 'المخزن الرئيسي', '70', '+10 كجم', '80']);

    await page.type(page.field('سبب الإرجاع (اختياري)'), 'زائد عن الحاجة');
    await page.press('تنفيذ المرتجع');
    const made = http.expectOne({ method: 'POST', url: `${ISSUES}/${DOC_ID}/return` });
    expect(made.request.headers.get('If-Match')).toBe('"11"');
    made.flush({ id: BACK, number: 'SI-2026-0008', status: 'Draft' });
    await settle();
    const header = http.expectOne({ method: 'PUT', url: `${ISSUES}/${BACK}` });
    expect(header.request.body).toMatchObject({ targetWarehouseId: MAIN, sourceWarehouseId: null, reason: 'زائد عن الحاجة' });
    header.flush(null, { headers: { ETag: '"20"' } });
    await settle();
    const lines = http.expectOne({ method: 'PUT', url: `${ISSUES}/${BACK}/lines` });
    expect(lines.request.body.lines).toHaveLength(1);
    expect(lines.request.body.lines).toMatchObject([{ itemId: RICE, qty: 10, returnAgainstLineId: 'line-1' }]);
    lines.flush(null, { headers: { ETag: '"21"' } });
    await settle();
    http.expectOne({ method: 'GET', url: BACK_URL }).flush(saved([line({ id: 'b1', uomId: 'kg', qty: 10, stockQty: 10, returnAgainstLineId: 'line-1' })]));
    await settle();
    http.expectOne(`${ISSUES}/${BACK}/submit`).flush({ id: BACK, number: 'SI-2026-0008', status: 'Submitted' });
    await settle();
    expect(url()).toBe(`/inventory/documents/${BACK}`);
  });

  it('more than what is left is refused in words beside its row, and nothing is saved', async () => {
    await open(NEW, [DOC_URL, issue()]);
    await page.type(page.field('الكمية', 1), '13');
    expect(row('زيت')).toContain('الباقي من المستند الأصلي 12، ولا يُرتجع أكثر منه.');
    expect(row('أرز')).not.toContain('ولا يُرتجع أكثر منه');
    await answerEffect(ISSUES, { canSubmit: false });
    await page.press('تنفيذ المرتجع');
    http.expectNone({ method: 'POST', url: `${ISSUES}/${DOC_ID}/return` });
    await page.type(page.field('الكمية', 1), '12');
    expect(row('زيت')).not.toContain('ولا يُرتجع أكثر منه');
  });

  it('with every row blank it says that a quantity is needed', async () => {
    await open(NEW, [DOC_URL, issue()]);
    await page.press('تنفيذ المرتجع');
    expect(page.all('[role="alert"]').map(words)).toEqual(['اكتب الكمية المرتجعة من صنف واحد على الأقل.']);
    http.expectNone({ method: 'POST', url: `${ISSUES}/${DOC_ID}/return` });
  });

  it('«إرجاع كل الباقي» fills every row', async () => {
    await open(NEW, [DOC_URL, issue()]);
    await page.press('إرجاع كل الباقي');
    expect([0, 1].map((n) => page.field('الكمية', n).value)).toEqual(['30', '12']);
  });

  it('a return to the supplier goes out of the warehouse; an item with nothing left to return has no row, and there is no price to type', async () => {
    const receipt = detail(
      { docType: 'PurchaseReceipt', number: 'PR-2026-0004', status: 'Submitted', sourceWarehouseId: null, targetWarehouseId: MAIN, issueTo: null, familyId: null, receiptKind: 'Purchase', supplierId: VENDOR },
      { lines: [oil({ leftToReturn: 12, rate: 30 }), line({ id: 'line-3', itemId: CHAIR, itemNameAr: 'كرسي متحرك', isLendable: true, leftToReturn: 0 })], allowedActions: ['return'] },
    );
    await open(NEW, [DOC_URL, receipt]);
    expect(words(page.byId('record-name'))).toBe('مرتجع للمورد جديد');
    expect(words(page.byId('draft-return-of'))).toBe('مرتجع إلى مورد الحبوب على المستند PR-2026-0004. تخرج الأصناف من المخزن الرئيسي.');
    expect(names()).toEqual(['زيت']);
    expect(words(root())).not.toContain('سعر الوحدة');
    expect(words(root())).not.toContain('الإجمالي');
    await page.type(page.field('الكمية'), '5');
    const why = 'الرصيد غير كافٍ من OIL-01 زيت في المخزن الرئيسي: المتاح 3، والمطلوب 5.';
    const asked = await answerEffect('/api/inventory/purchase-receipts', { canSubmit: false, problems: [why], lineProblems: [{ lineNo: 1, message: why, available: 3 }] });
    expect(asked.request.body.lines).toMatchObject([{ itemId: OIL, qty: 5, rate: null }]);
    expect(row('زيت')).toContain(why);
  });

  it('a saved return opens with every row of its original: what was left out can still be typed', async () => {
    await open(`/inventory/documents/${BACK}?edit=1`, [BACK_URL, saved([oil({ id: 'b1', qty: 5, stockQty: 5, returnAgainstLineId: 'line-2' })])], [DOC_URL, issue()]);
    expect(words(page.byId('record-name'))).toBe('تعديل مرتجع صرف');
    expect(names()).toEqual(['أرز', 'زيت']);
    expect([0, 1].map((n) => page.field('الكمية', n).value)).toEqual(['', '5']);
    expect((await answerEffect()).request.body.returnAgainstId).toBe(DOC_ID);
    await page.type(page.field('الكمية', 0), '30');
    await answerEffect();
    await page.press('حفظ كمسودة');
    http.expectOne({ method: 'PUT', url: `${ISSUES}/${BACK}` }).flush(null, { headers: { ETag: '"22"' } });
    await settle();
    expect(http.expectOne({ method: 'PUT', url: `${ISSUES}/${BACK}/lines` }).request.body.lines).toMatchObject([{ returnAgainstLineId: 'line-1', qty: 30 }, { returnAgainstLineId: 'line-2', qty: 5 }]);
  });

  it('its original cannot be read: what was saved is still there to finish', async () => {
    await open(`/inventory/documents/${BACK}?edit=1`, [BACK_URL, saved([oil({ id: 'b1', qty: 5, stockQty: 5, returnAgainstLineId: 'line-2' })])]);
    http.expectOne({ method: 'GET', url: DOC_URL }).flush(null, { status: 404, statusText: 'x' });
    await settle();
    expect(names()).toEqual(['زيت']);
    expect(page.field('الكمية').value).toBe('5');
  });

  it('a document that cannot be returned any more shows itself instead', async () => {
    await open(NEW, [DOC_URL, issue({ allowedActions: ['cancel'] })]);
    expect(url()).toBe(`/inventory/documents/${DOC_ID}`);
  });

  it('the original changed meanwhile: what is left now is read, and what was typed stays', async () => {
    await open(NEW, [DOC_URL, issue()]);
    await page.type(page.field('الكمية', 0), '30');
    await answerEffect();
    await page.press('تنفيذ المرتجع');
    const why = refusal('Doc.Stale', 'تغيّر المستند.');
    http.expectOne({ method: 'POST', url: `${ISSUES}/${DOC_ID}/return` }).flush(why.body, why.options);
    await settle();
    http.expectOne({ method: 'GET', url: DOC_URL }).flush(issue({ version: '12', lines: [line({ leftToReturn: 10 }), oil({ leftToReturn: 12 })] }));
    await settle();
    expect(words(page.byId('draft-error'))).toBe('تغيّر المستند الأصلي، وهذا هو الباقي منه الآن. راجع الكميات ثم أعد المحاولة.');
    expect(page.field('الكمية', 0).value).toBe('30');
    expect(row('أرز')).toContain('الباقي من المستند الأصلي 10، ولا يُرتجع أكثر منه.');
  });

  it('«إلغاء» of a new return goes back to its original, and nothing was saved', async () => {
    await open(NEW, [DOC_URL, issue()]);
    await page.press('إلغاء');
    expect(url()).toBe(`/inventory/documents/${DOC_ID}`);
    http.expectNone({ method: 'POST', url: `${ISSUES}/${DOC_ID}/return` });
  });
});
