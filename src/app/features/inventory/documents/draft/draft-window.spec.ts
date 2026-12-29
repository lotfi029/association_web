import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import type { WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocType, DocumentDetail, DocumentPreview } from '@data/inventory/models/document.model';
import { DOCUMENT_ROUTES } from '@data/inventory/models/document.model';
import { ScopeStore } from '@data/reference/scope.store';
import { BAG, BRANCH, CHAIR, DOC_ID, DOC_URL, FAMILY, KEEPER, MAIN, MANAGER, RICE, VENDOR, detail, documentProviders, effect, effectRow, reader, refusal, screen, words } from '../document.fixture';
import { DraftWindow } from './draft-window';

const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

describe('DraftWindow: a new stock document, finished in one window', () => {
  let fixture: ComponentFixture<DraftWindow>;
  let http: HttpTestingController;
  let done: string[];
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  const page = reader(root, settle);

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  async function open(type: DocType, held: readonly string[] = KEEPER): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...documentProviders(held)] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DraftWindow);
    done = [];
    fixture.componentInstance.done.subscribe((id) => done.push(id));
    fixture.componentRef.setInput('type', type);
    fixture.componentRef.setInput('open', true);
    await settle();
  }

  const url = (type: DocType, step = ''): string => `/api/inventory/${DOCUMENT_ROUTES[type]}${step}`;
  const uoms = async (rows: readonly unknown[] = []): Promise<void> => {
    http.match((r) => r.url.endsWith('/uoms')).forEach((r) => r.flush(rows));
    await settle();
  };
  /** The API answers what the document would do; gives back what it was asked. */
  async function answerEffect(type: DocType, after: DocumentPreview = effect()): Promise<TestRequest> {
    // It is asked for once the typing stops, however busy the computer is.
    const asked = await vi.waitFor(async () => {
      await settle();
      return http.expectOne({ method: 'POST', url: url(type, '/preview') });
    }, { timeout: 10_000, interval: 50 });
    asked.flush(after);
    await settle();
    return asked;
  }
  /** The document is saved, and read back with its version. */
  async function answerSaved(type: DocType, saved: DocumentDetail): Promise<TestRequest> {
    const sent = http.expectOne({ method: 'POST', url: url(type) });
    sent.flush({ id: DOC_ID, number: saved.header.number, status: 'Draft' });
    await settle();
    http.expectOne({ method: 'GET', url: DOC_URL }).flush(saved);
    await settle();
    return sent;
  }

  const receipt = (over: Partial<DocumentDetail> = {}): DocumentDetail =>
    detail(
      { docType: 'PurchaseReceipt', number: 'PR-2026-0009', sourceWarehouseId: null, targetWarehouseId: MAIN, issueTo: null, familyId: null, receiptKind: 'Purchase', supplierId: VENDOR },
      { allowedActions: ['edit', 'submit'], ...over },
    );

  it('a receipt: what the balance becomes shows before «استلام», which saves it and finishes it', async () => {
    await open('PurchaseReceipt');
    await page.type(page.field('المخزن'), MAIN);
    await page.pick('المورد', 'مورد الحبوب');
    await page.pick('أضف صنفًا', 'أرز');
    await uoms();
    await page.type(page.field('الكمية'), '50');
    await page.type(page.field('سعر الوحدة'), '12');
    const asked = await answerEffect('PurchaseReceipt', effect({ rows: [effectRow({ qtyBefore: 120, qtyChange: 50, qtyAfter: 170 })] }));
    expect(asked.request.body.lines).toMatchObject([{ itemId: RICE, uomId: null, qty: 50, rate: 12 }]);
    expect(page.table('doc-effect')[1].slice(0, 5)).toEqual(['أرز', 'المخزن الرئيسي', '120', '+50 كجم', '170']);
    expect(words(root())).not.toMatch(GUID);

    await page.press('استلام');
    const sent = await answerSaved('PurchaseReceipt', receipt());
    expect(sent.request.body.header).toMatchObject({ targetWarehouseId: MAIN, receiptKind: 'Purchase', supplierId: VENDOR });
    expect(sent.request.body.lines).toMatchObject([{ itemId: RICE, qty: 50, rate: 12 }]);
    const finish = http.expectOne(url('PurchaseReceipt', `/${DOC_ID}/submit`));
    expect(finish.request.headers.get('If-Match')).toBe('"11"');
    finish.flush({ id: DOC_ID, number: 'PR-2026-0009', status: 'Submitted' });
    await settle();
    expect(done).toEqual([DOC_ID]);
  });

  /** An item with everything that stands with it. */
  const row = (name: string): HTMLElement => page.all<HTMLElement>('ams-entry-row').find((r) => r.getAttribute('aria-label') === name)?.closest<HTMLElement>('[data-line]') as HTMLElement;

  it('an issue: a shortage stands beside its own row with what is available, and nothing is saved until it is corrected', async () => {
    const why = 'الرصيد غير كافٍ من OIL-01 زيت في المخزن الرئيسي: المتاح 10، والمطلوب 25.';
    await open('StockIssue');
    await page.type(page.field('من مخزن'), MAIN);
    await page.pick('الأسرة', 'سعاد علي');
    await page.pick('أضف صنفًا', 'أرز');
    await page.pick('أضف صنفًا', 'زيت');
    await uoms();
    await page.type(page.field('الكمية', 0), '50');
    await page.type(page.field('الكمية', 1), '25');
    await answerEffect('StockIssue', effect({ canSubmit: false, problems: [why], lineProblems: [{ lineNo: 2, message: why, available: 10 }] }));
    expect(words(row('زيت'))).toContain(why);
    expect(words(row('أرز'))).not.toContain('غير كافٍ');
    expect(page.table('doc-effect')).toHaveLength(2);

    await page.press('صرف');
    http.expectNone({ method: 'POST', url: url('StockIssue') });
    await page.type(page.field('الكمية', 1), '10');
    await answerEffect('StockIssue');
    expect(words(row('زيت'))).not.toContain('غير كافٍ');
    await page.press('صرف');
    const sent = await answerSaved('StockIssue', detail({}, { allowedActions: ['edit', 'submit'] }));
    expect(sent.request.body.header).toMatchObject({ sourceWarehouseId: MAIN, issueTo: 'Family', familyId: FAMILY });
    http.expectOne(url('StockIssue', `/${DOC_ID}/submit`)).flush({ id: DOC_ID, number: 'SI-2026-0007', status: 'Submitted' });
    await settle();
    expect(done).toEqual([DOC_ID]);
  });

  it('what is missing is said beside its field once it is pressed, and nothing is saved', async () => {
    await open('PurchaseReceipt');
    const said = (): string[] => page.all('[role="alert"], [data-field-error]').map(words);
    expect(said()).toEqual([]);
    await page.press('استلام');
    expect(said()).toEqual(['اختر المخزن.', 'اختر المورد.', 'أضف صنفًا واحدًا على الأقل.']);
    await page.pick('أضف صنفًا', 'أرز');
    await uoms();
    expect(said()).toEqual(['اختر المخزن.', 'اختر المورد.', 'اكتب الكمية.']);
    http.expectNone({ method: 'POST', url: url('PurchaseReceipt') });
  });

  it('a quantity is typed in any of the units of the item, and shows in its stock unit', async () => {
    await open('StockIssue');
    await page.type(page.field('من مخزن'), MAIN);
    await page.pick('أضف صنفًا', 'أرز');
    await uoms([{ uomId: 'kg', nameAr: 'كجم', factor: 1, source: 'Stock' }, { uomId: BAG, nameAr: 'شيكارة', factor: 25, source: 'Item' }]);
    expect([...page.field('الوحدة').querySelectorAll('option')].map(words)).toEqual(['كجم', 'شيكارة = 25 كجم']);
    await page.type(page.field('الكمية'), '2');
    await page.type(page.field('الوحدة'), BAG);
    expect(words(row('أرز'))).toContain('= 50 كجم');
    const asked = await answerEffect('StockIssue');
    expect(asked.request.body.lines).toMatchObject([{ itemId: RICE, uomId: BAG, qty: 2 }]);
    expect(words(row('أرز'))).toContain('المتاح 120 كجم');
  });

  /** An issue to a family of 50 kg of rice, its effect on screen. */
  async function typeIssue(after: DocumentPreview = effect()): Promise<void> {
    await open('StockIssue');
    await page.type(page.field('من مخزن'), MAIN);
    await page.pick('الأسرة', 'سعاد علي');
    await page.pick('أضف صنفًا', 'أرز');
    await uoms();
    await page.type(page.field('الكمية'), '50');
    await answerEffect('StockIssue', after);
  }
  const issue = (over: Partial<DocumentDetail> = {}): DocumentDetail => detail({}, { allowedActions: ['edit', 'submit'], ...over });

  it('«حفظ كمسودة» keeps what is typed without finishing it, though it could not be finished yet', async () => {
    const why = 'الرصيد غير كافٍ من RICE-01 أرز في المخزن الرئيسي: المتاح 10، والمطلوب 50.';
    await typeIssue(effect({ canSubmit: false, problems: [why], lineProblems: [{ lineNo: 1, message: why, available: 10 }] }));
    await page.press('حفظ كمسودة');
    const sent = await answerSaved('StockIssue', issue());
    expect(sent.request.body.lines).toMatchObject([{ itemId: RICE, qty: 50 }]);
    http.expectNone((r) => r.url.endsWith('/submit'));
    expect(done).toEqual([DOC_ID]);
  });

  it('a refusal of the server stays in the window; the draft is there, and the next press changes it instead of making another', async () => {
    await typeIssue();
    await page.press('صرف');
    await answerSaved('StockIssue', issue());
    const why = refusal('Issue.ProofRequired', 'أرفق إثبات الاستلام قبل الصرف.', 400);
    http.expectOne(url('StockIssue', `/${DOC_ID}/submit`)).flush(why.body, why.options);
    await settle();
    expect(words(page.byId('draft-error'))).toBe('أرفق إثبات الاستلام قبل الصرف.');
    expect(done).toEqual([]);

    await page.type(page.field('ملاحظات (اختياري)'), 'توزيع ديسمبر');
    await page.press('صرف');
    http.expectNone({ method: 'POST', url: url('StockIssue') });
    const header = http.expectOne({ method: 'PUT', url: url('StockIssue', `/${DOC_ID}`) });
    expect(header.request.headers.get('If-Match')).toBe('"11"');
    expect(header.request.body).toMatchObject({ notes: 'توزيع ديسمبر' });
    header.flush(null, { headers: { ETag: '"12"' } });
    await settle();
    const lines = http.expectOne({ method: 'PUT', url: url('StockIssue', `/${DOC_ID}/lines`) });
    expect(lines.request.headers.get('If-Match')).toBe('"12"');
    lines.flush(null, { headers: { ETag: '"13"' } });
    await settle();
    http.expectOne({ method: 'GET', url: DOC_URL }).flush(issue({ version: '13' }));
    await settle();
    const finish = http.expectOne(url('StockIssue', `/${DOC_ID}/submit`));
    expect(finish.request.headers.get('If-Match')).toBe('"13"');
    finish.flush({ id: DOC_ID, number: 'SI-2026-0007', status: 'Submitted' });
    await settle();
    expect(done).toEqual([DOC_ID]);
  });

  it('an opening balance of a «صنف عهدة»: its devices are numbered by themselves, or one number is typed for each', async () => {
    await open('OpeningBalance', MANAGER);
    await page.type(page.field('المخزن'), MAIN);
    await page.pick('أضف صنفًا', 'كرسي متحرك');
    await uoms();
    await page.type(page.field('الكمية'), '2');
    await page.type(page.field('سعر الوحدة'), '900');
    const auto = page.field('ترقيم تلقائي للأجهزة');
    expect(auto.checked).toBe(true);
    expect((await answerEffect('OpeningBalance')).request.body.lines).toMatchObject([{ itemId: CHAIR, autoNumber: true, serialNumbers: null }]);

    auto.click();
    await settle();
    await page.type(page.field('الأرقام التسلسلية: رقم في كل سطر'), 'SN-1');
    await answerEffect('OpeningBalance');
    await page.press('تسجيل الرصيد');
    expect(words(row('كرسي متحرك'))).toContain('عدد الأرقام التسلسلية (1) لا يساوي الكمية (2).');
    http.expectNone({ method: 'POST', url: url('OpeningBalance') });
    await page.type(page.field('الأرقام التسلسلية: رقم في كل سطر'), 'SN-1\nSN-2');
    await answerEffect('OpeningBalance');
    await page.press('تسجيل الرصيد');
    expect(http.expectOne({ method: 'POST', url: url('OpeningBalance') }).request.body.lines).toMatchObject([{ autoNumber: false, serialNumbers: ['SN-1', 'SN-2'], rate: 900 }]);
  });

  it('a draft whose reading back was lost is not made twice', async () => {
    await typeIssue();
    await page.press('صرف');
    http.expectOne({ method: 'POST', url: url('StockIssue') }).flush({ id: DOC_ID, number: 'SI-2026-0007', status: 'Draft' });
    await settle();
    http.expectOne({ method: 'GET', url: DOC_URL }).flush(null, { status: 500, statusText: 'x' });
    await settle();
    expect(page.byId('draft-error')).not.toBeNull();
    await page.press('صرف');
    http.expectNone({ method: 'POST', url: url('StockIssue') });
    http.expectOne({ method: 'PUT', url: url('StockIssue', `/${DOC_ID}`) });
  });

  it('data that is saved while its items are refused goes on from its new version', async () => {
    await typeIssue();
    await page.press('صرف');
    await answerSaved('StockIssue', issue());
    http.expectOne(url('StockIssue', `/${DOC_ID}/submit`)).flush(refusal('x', 'لا').body, refusal('x', 'لا').options);
    await settle();
    await page.type(page.field('ملاحظات (اختياري)'), 'توزيع');
    const versions: (string | null)[] = [];
    for (const next of ['"12"', '"13"']) {
      await page.press('صرف');
      const header = http.expectOne({ method: 'PUT', url: url('StockIssue', `/${DOC_ID}`) });
      versions.push(header.request.headers.get('If-Match'));
      header.flush(null, { headers: { ETag: next } });
      await settle();
      http.expectOne({ method: 'PUT', url: url('StockIssue', `/${DOC_ID}/lines`) }).flush(null, { status: 503, statusText: 'x' });
      await settle();
    }
    expect(versions).toEqual(['"11"', '"12"']);
  });

  it('a transfer to a warehouse that confirms its receipt is sent: the button and the words say it', async () => {
    await open('StockTransfer');
    expect(page.buttons()).toContain('تحويل');
    await page.type(page.field('من مخزن'), MAIN);
    await page.type(page.field('إلى مخزن'), BRANCH);
    expect(page.buttons()).toContain('إرسال');
    expect(words(page.byId('draft-two-step'))).toBe('عند الإرسال تخرج الأصناف من المخزن الرئيسي، ولا تدخل مخزن الفرع إلا عند استلامها.');
    await page.pick('أضف صنفًا', 'زيت');
    await uoms();
    await page.type(page.field('الكمية'), '12');
    await answerEffect('StockTransfer');
    await page.press('إرسال');
    await answerSaved('StockTransfer', detail({ docType: 'StockTransfer', number: 'ST-2026-0004', targetWarehouseId: BRANCH }, { twoStep: true, allowedActions: ['edit', 'dispatch'] }));
    http.expectOne(url('StockTransfer', `/${DOC_ID}/dispatch`)).flush({ id: DOC_ID, number: 'ST-2026-0004', status: 'InTransit' });
    await settle();
    expect(done).toEqual([DOC_ID]);
  });

  it('a transfer in one step moves the devices that are ticked, and their number is the quantity', async () => {
    await open('StockTransfer', [...KEEPER, 'Inventory.Lending.View']);
    await page.type(page.field('من مخزن'), BRANCH);
    await page.type(page.field('إلى مخزن'), MAIN);
    await page.pick('أضف صنفًا', 'كرسي متحرك');
    await uoms();
    const units = http.expectOne((r) => r.url === '/api/inventory/lendable-units');
    expect([units.request.params.get('productId'), units.request.params.get('warehouseId'), units.request.params.get('status')]).toEqual([CHAIR, BRANCH, 'Available']);
    units.flush([{ id: 'u1', unitNumber: 'LU-0001', serialNumber: 'SN-1' }, { id: 'u2', unitNumber: 'LU-0002', serialNumber: null }], { headers: { 'X-Total-Count': '2' } });
    await settle();
    await page.press('تحويل');
    expect(words(row('كرسي متحرك'))).toContain('اختر الأجهزة التي تُنقل.');
    const tick = (label: string): void => page.all<HTMLLabelElement>('ams-check-list label').find((l) => words(l) === label)!.querySelector('input')!.click();
    tick('LU-0001 · SN-1');
    tick('LU-0002');
    const asked = await answerEffect('StockTransfer');
    expect(asked.request.body.lines).toMatchObject([{ itemId: CHAIR, qty: 2, unitIds: ['u1', 'u2'] }]);
  });

  it('«تحديث سعر الصنف؟» is asked on a purchase, and not on a donation', async () => {
    await open('PurchaseReceipt');
    await page.type(page.field('المخزن'), MAIN);
    await page.pick('المورد', 'مورد الحبوب');
    await page.pick('أضف صنفًا', 'أرز');
    await uoms();
    page.field('تحديث سعر الصنف؟').click();
    await settle();
    await page.press('حفظ كمسودة');
    expect(http.expectOne({ method: 'POST', url: url('PurchaseReceipt') }).request.body.lines).toMatchObject([{ updatePrice: true }]);
    await page.press('تبرع عيني');
    expect(words(root())).not.toContain('تحديث سعر الصنف؟');
  });

  it('the proof of an issue to a family is chosen here, and goes with the document before it is finished', async () => {
    await typeIssue();
    const drop = root().querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(drop, 'files', { value: [new File(['x'], 'proof.png', { type: 'image/png' })] });
    drop.dispatchEvent(new Event('change'));
    await settle();
    expect(words(page.byId('draft-files'))).toContain('إثبات استلام · proof.png');
    await page.press('صرف');
    await answerSaved('StockIssue', issue());
    const file = http.expectOne({ method: 'POST', url: url('StockIssue', `/${DOC_ID}/attachments`) });
    expect((file.request.body as FormData).get('kind')).toBe('Proof');
    http.expectNone(url('StockIssue', `/${DOC_ID}/submit`));
    file.flush({ id: 'a1' });
    await settle();
    http.expectOne(url('StockIssue', `/${DOC_ID}/submit`)).flush({ id: DOC_ID, number: 'SI-2026-0007', status: 'Submitted' });
    await settle();
    expect(done).toEqual([DOC_ID]);
  });

  it('the button waits until what is typed shows its effect', async () => {
    await typeIssue();
    await page.type(page.field('الكمية'), '60');
    await expect(page.press('صرف')).rejects.toThrow('«صرف» is off');
    await answerEffect('StockIssue');
    await page.press('صرف');
    http.expectOne({ method: 'POST', url: url('StockIssue') });
  });

  it('who may write it and not finish it saves a draft, and has no button to finish', async () => {
    await open('StockIssue', KEEPER.filter((p) => !p.endsWith('.Submit')));
    expect(page.buttons()).toContain('حفظ كمسودة');
    expect(page.buttons()).not.toContain('صرف');
  });

  it('a receipt has a total once a price is typed, and «—» while another line still has none', async () => {
    await open('PurchaseReceipt');
    await page.pick('أضف صنفًا', 'أرز');
    await page.pick('أضف صنفًا', 'زيت');
    await uoms();
    await page.type(page.field('الكمية', 0), '2');
    await page.type(page.field('الكمية', 1), '3');
    expect(page.byId('draft-total')).toBeNull();
    await page.type(page.field('سعر الوحدة', 0), '10');
    expect(words(page.byId('draft-total'))).toBe('الإجمالي —');
    await page.type(page.field('سعر الوحدة', 1), '4');
    expect(words(page.byId('draft-total'))).toBe('الإجمالي 32.00 ج.م.');
  });

  it('an effect that could not be worked out says so and is asked for again; the old one does not stay', async () => {
    await typeIssue();
    await page.type(page.field('الكمية'), '60');
    const asked = await vi.waitFor(async () => {
      await settle();
      return http.expectOne({ method: 'POST', url: url('StockIssue', '/preview') });
    }, { timeout: 10_000, interval: 50 });
    asked.flush(null, { status: 500, statusText: 'x' });
    await settle();
    expect(page.byId('doc-effect')).toBeNull();
    await page.press('إعادة المحاولة');
    await answerEffect('StockIssue');
    expect(page.byId('doc-effect')).not.toBeNull();
  });

  it('the warehouse chosen at the top of the app is there already, and counts as nothing typed', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...documentProviders(KEEPER)] });
    (TestBed.inject(ScopeStore).selectedWarehouseId as WritableSignal<string | null>).set(MAIN);
    fixture = TestBed.createComponent(DraftWindow);
    fixture.componentRef.setInput('type', 'StockIssue');
    fixture.componentRef.setInput('open', true);
    await settle();
    expect(page.field('من مخزن').value).toBe(MAIN);
    await page.press('إلغاء');
    expect(page.byId('draft-window')).toBeNull();
  });

  it('on a phone the window is the whole screen, a number brings the keyboard of digits, and the main button is the first at the bottom', async () => {
    screen(true);
    vi.stubGlobal('innerWidth', 390);
    await open('PurchaseReceipt');
    await page.pick('أضف صنفًا', 'أرز');
    await uoms();
    expect(root().querySelector('.ams-drawer--full')).not.toBeNull();
    expect(['الكمية', 'سعر الوحدة'].map((f) => page.field(f).inputMode || page.field(f).getAttribute('inputmode'))).toEqual(['decimal', 'decimal']);
    expect(words(root().querySelector('.ams-drawer__foot button'))).toBe('استلام');
  });

  it('an item is taken off again', async () => {
    await typeIssue();
    await page.press('إزالة');
    expect(row('أرز')).toBeUndefined();
    expect(page.byId('doc-effect')).toBeNull();
  });
});
