import { HttpTestingController } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentDetail, DocumentPreview } from '@data/inventory/models/document.model';
import { DOCUMENT_ROUTES } from '@data/inventory/models/document.model';
import { ToastBus } from '@util/toast-bus';
import { BRANCH, DOC_ID, DOC_URL, KEEPER, MAIN, MANAGER, VENDOR, VIEW, detail, documentProviders, effect, effectRow, line, oil, reader, refusal, screen, words } from '../document.fixture';
import { DocumentWindow } from './document-window';

const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

describe('DocumentWindow: one stock document', () => {
  let fixture: ComponentFixture<DocumentWindow>;
  let http: HttpTestingController;
  let changes: number;
  // The windows on top are drawn beside the component, so the whole page is read.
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
    TestBed.resetTestingModule();
  });

  const typed = (d: DocumentDetail): string => `/api/inventory/${DOCUMENT_ROUTES[d.header.docType]}/${DOC_ID}`;

  /** The API answers the open document's read with `d`, and its effect with `after` (a cancelled one has none to ask for). */
  async function answer(d: DocumentDetail, after: DocumentPreview = effect()): Promise<void> {
    await settle();
    http.expectOne({ method: 'GET', url: DOC_URL }).flush(d);
    await settle();
    if (d.header.status !== 'Cancelled') http.expectOne(`${typed(d)}/preview`).flush(after);
    await settle();
  }

  async function open(held: readonly string[], d: DocumentDetail, after?: DocumentPreview, inputs: Record<string, unknown> = {}): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...documentProviders(held)] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DocumentWindow);
    changes = 0;
    fixture.componentInstance.changed.subscribe(() => changes++);
    fixture.componentRef.setInput('documentId', DOC_ID);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    await answer(d, after);
  }

  const facts = (): Record<string, string> => {
    const list = page.byId('doc-facts');
    const names = [...(list?.querySelectorAll('dt') ?? [])].map(words);
    const values = [...(list?.querySelectorAll('dd') ?? [])].map(words);
    return Object.fromEntries(names.map((n, i) => [n, values[i]]));
  };

  describe('its data, its items and its effect on the balance, in one view', () => {
    it('an issue to a family: names and never an id', async () => {
      await open(VIEW, detail({}, { notes: 'توزيع ديسمبر' }));
      expect(words(root())).toContain('SI-2026-0007');
      expect(words(root())).toContain('مسودة');
      expect(facts()).toEqual({ التاريخ: '25/12/2026', الأسرة: 'سعاد علي', المخزن: 'المخزن الرئيسي', ملاحظات: 'توزيع ديسمبر' });
      expect(page.table('doc-lines')).toEqual([
        ['الصنف', 'الكمية'],
        ['أرز RICE-01', '2 شيكارة 50 كجم'],
        ['زيت OIL-01', '12 كجم'],
      ]);
      expect(page.table('doc-effect')).toEqual([
        ['الصنف', 'المخزن', 'قبل', 'التغيير', 'بعد', 'متوسط التكلفة'],
        ['أرز', 'المخزن الرئيسي', '120', '-50 كجم', '70', '10.00 ج.م.'],
      ]);
      expect(words(root())).not.toMatch(GUID);
    });

    it('a transfer with a shortage: what was sent, what came, and why less', async () => {
      await open(VIEW, detail(
        { docType: 'StockTransfer', number: 'ST-2026-0002', status: 'Submitted', issueTo: null, familyId: null, targetWarehouseId: BRANCH },
        { twoStep: true, shortfallReason: 'كسر في الطريق', lines: [oil({ receivedQty: 10, shortfall: 2 })] },
      ));
      expect(facts()).toMatchObject({ 'من مخزن': 'المخزن الرئيسي', 'إلى مخزن': 'مخزن الفرع' });
      expect(page.table('doc-lines')).toEqual([['الصنف', 'أُرسل', 'استُلم'], ['زيت OIL-01', '12 كجم', '10 كجم']]);
      expect(words(root())).toContain('استُلم أقل مما أُرسل: كسر في الطريق');
    });

    it('a count: the balance, what was counted and the difference', async () => {
      await open(MANAGER, detail(
        { docType: 'StockAdjustment', number: 'SA-2026-0003', sourceWarehouseId: null, targetWarehouseId: MAIN, issueTo: null, familyId: null, reason: 'جرد دوري' },
        { lines: [oil({ systemQty: 14, countedQty: 12, difference: -2 }), line({ systemQty: 50 })] },
      ), effect({ adjustmentValue: 20 }));
      expect(facts()).toMatchObject({ السبب: 'جرد دوري' });
      expect(page.table('doc-lines')).toEqual([['الصنف', 'الرصيد', 'المعدود', 'الفرق'], ['زيت OIL-01', '14 كجم', '12 كجم', '-2 كجم'], ['أرز RICE-01', '50 كجم', 'لم يُعدّ', '—']]);
      expect(words(root())).toContain('قيمة التسوية 20.00 ج.م.');
    });

    const receipt = { docType: 'PurchaseReceipt', number: 'PR-2026-0004', sourceWarehouseId: null, targetWarehouseId: MAIN, issueTo: null, familyId: null, receiptKind: 'Purchase', supplierId: VENDOR } as const;

    it('a receipt has its prices and their total', async () => {
      await open(MANAGER, detail(receipt, { referenceNumber: 'F-88', lines: [oil({ rate: 30 }), line({ rate: 200 })] }));
      expect(facts()).toMatchObject({ المورد: 'مورد الحبوب', 'رقم مرجعي': 'F-88' });
      expect(page.table('doc-lines').slice(0, 2)).toEqual([['الصنف', 'الكمية', 'سعر الوحدة', 'القيمة'], ['زيت OIL-01', '12 كجم', '30.00 ج.م.', '360.00 ج.م.']]);
      expect(words(page.byId('doc-total'))).toBe('الإجمالي 760.00 ج.م.');
    });

    it('the devices of a «صنف عهدة» and the note of a line, under the items', async () => {
      await open(MANAGER, detail(receipt, { lines: [oil({ itemNameAr: 'كرسي متحرك', isLendable: true, serialNumbers: ['SN-1', 'SN-2'], notes: 'مستعمل' }), line({ isLendable: true })] }));
      expect(words(page.byId('doc-details'))).toContain('كرسي متحرك');
      expect(words(page.byId('doc-details'))).toContain('مستعمل');
      expect(page.all('[data-testid="doc-details"] bdi').map(words)).toEqual(['SN-1', 'SN-2']);
      expect(words(page.byId('doc-details'))).toContain('ترقيم تلقائي للأجهزة');
    });

    it('a price the reader may not see is «—», never 0, and so is the total', async () => {
      await open(KEEPER, detail({ ...receipt, status: 'Submitted' }, { lines: [oil()] }), effect({ rows: [effectRow({ rateBefore: null as never, rateAfter: null as never })] }));
      expect(page.table('doc-lines')[1]).toEqual(['زيت OIL-01', '12 كجم', '—', '—']);
      expect(words(page.byId('doc-total'))).toBe('الإجمالي —');
      expect(page.table('doc-effect')[0]).not.toContain('متوسط التكلفة');
    });

    it('a finished one is «منفَّذ» and shows what it did', async () => {
      await open(VIEW, detail({ status: 'Submitted' }));
      expect(words(page.byId('doc-status'))).toBe('منفَّذ');
      expect(page.table('doc-effect')[1]).toContain('70');
    });

    it('a cancelled one says why, and has no effect to show', async () => {
      await open(VIEW, detail({ status: 'Cancelled' }, { cancelReason: 'صُرف مرتين' }));
      expect(words(root())).toContain('أُلغي: صُرف مرتين');
      expect(page.byId('doc-effect')).toBeNull();
    });
  });

  const STEPS = ['استلام', 'صرف', 'تحويل', 'إرسال', 'تسوية', 'تسجيل الرصيد', 'تنفيذ المرتجع', 'إكمال البيانات', 'تعديل', 'إنشاء مرتجع', 'تعديل في نسخة جديدة', 'إلغاء المستند', 'حذف المسودة'];
  const steps = (): string[] => page.buttons().filter((b) => STEPS.includes(b));

  describe('its steps', () => {
    it.each([
      ['a ready draft', {}, { allowedActions: ['edit', 'delete', 'submit'] }, ['صرف', 'تعديل', 'حذف المسودة']],
      ['a two-step transfer', { docType: 'StockTransfer', targetWarehouseId: BRANCH }, { twoStep: true, allowedActions: ['dispatch'] }, ['إرسال']],
      ['a one-step transfer', { docType: 'StockTransfer', targetWarehouseId: BRANCH }, { allowedActions: ['submit'] }, ['تحويل']],
      ['a transfer on its way', { docType: 'StockTransfer', targetWarehouseId: BRANCH, status: 'InTransit' }, { twoStep: true, allowedActions: ['cancel', 'receive'] }, ['استلام', 'إلغاء المستند']],
      ['a finished issue', { status: 'Submitted' }, { allowedActions: ['cancel', 'return'] }, ['إنشاء مرتجع', 'إلغاء المستند']],
      ['a cancelled one', { status: 'Cancelled' }, { allowedActions: ['amend'] }, ['تعديل في نسخة جديدة']],
      ['one the reader may only see', {}, { allowedActions: [] }, []],
    ] as const)('%s: only what the server allows this reader', async (_name, header, over, offered) => {
      await open(KEEPER, detail(header, over));
      expect(steps()).toEqual(offered);
    });

    it('a draft that cannot be finished says why, and offers to complete it instead of finishing it', async () => {
      const why = 'الرصيد غير كافٍ من RICE-01 أرز في المخزن الرئيسي: المتاح 10، والمطلوب 50.';
      await open(KEEPER, detail({}, { allowedActions: ['edit', 'delete', 'submit'] }), effect({ canSubmit: false, problems: [why] }));
      expect(words(page.byId('doc-problem'))).toBe(why);
      expect(steps()).toEqual(['إكمال البيانات', 'حذف المسودة']);
      const go = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      await page.press('إكمال البيانات');
      expect(go).toHaveBeenCalledWith(['/inventory/documents', DOC_ID], { queryParams: { edit: '1' } });
    });

    it('«صرف» finishes the version on screen, and shows it «منفَّذ»', async () => {
      await open(KEEPER, detail({}, { allowedActions: ['submit'] }));
      await page.press('صرف');
      const sent = http.expectOne({ method: 'POST', url: `/api/inventory/stock-issues/${DOC_ID}/submit` });
      expect(sent.request.headers.get('If-Match')).toBe('"11"');
      sent.flush({ id: DOC_ID, number: 'SI-2026-0007', status: 'Submitted' });
      await answer(detail({ status: 'Submitted' }));
      expect(words(page.byId('doc-status'))).toBe('منفَّذ');
      expect(steps()).toEqual([]);
      expect(changes).toBe(1);
      expect(TestBed.inject(ToastBus).messages().at(-1)?.text).toContain('نُفِّذ');
    });

    it('a refusal stays with the document, in the words of the server', async () => {
      await open(KEEPER, detail({}, { allowedActions: ['submit'] }));
      await page.press('صرف');
      const why = refusal('Issue.ProofRequired', 'أرفق إثبات الاستلام قبل الصرف.', 400);
      http.expectOne(`/api/inventory/stock-issues/${DOC_ID}/submit`).flush(why.body, why.options);
      await answer(detail({}, { allowedActions: ['submit'] }));
      expect(words(root().querySelector('[role="alert"]'))).toBe('أرفق إثبات الاستلام قبل الصرف.');
      expect(steps()).toEqual(['صرف']);
    });

    it('«إرسال» sends the first step of a two-step transfer', async () => {
      const transfer = { docType: 'StockTransfer', targetWarehouseId: BRANCH } as const;
      await open(KEEPER, detail(transfer, { twoStep: true, allowedActions: ['dispatch'] }));
      expect(words(page.byId('doc-two-step'))).toBe('عند الإرسال تخرج الأصناف من المخزن الرئيسي، ولا تدخل مخزن الفرع إلا عند استلامها.');
      await page.press('إرسال');
      http.expectOne(`/api/inventory/stock-transfers/${DOC_ID}/dispatch`).flush({ id: DOC_ID, number: 'ST-2026-0002', status: 'InTransit' });
      await answer(detail({ ...transfer, status: 'InTransit' }, { twoStep: true }));
      expect(words(page.byId('doc-on-way'))).toBe('خرجت الأصناف من المخزن الرئيسي، وتدخل مخزن الفرع عند استلامها.');
    });

    describe('the receipt of a transfer', () => {
      const onWay = detail(
        { docType: 'StockTransfer', targetWarehouseId: BRANCH, status: 'InTransit' }, { twoStep: true, allowedActions: ['receive'], lines: [oil()] },
      );
      const RECEIVE = `/api/inventory/stock-transfers/${DOC_ID}/receive`;
      const type = (input: HTMLInputElement, value: string) => page.type(input, value);

      it('is filled with what was sent; less needs its reason', async () => {
        await open(KEEPER, onWay);
        await page.press('استلام');
        expect(page.field('المستلم من زيت').value).toBe('12');
        await type(page.field('المستلم من زيت'), '10');
        await page.press('تأكيد الاستلام');
        http.expectNone(RECEIVE);
        expect(words(page.byId('doc-receive-dialog'))).toContain('اذكر سبب العجز.');
        await type(page.field('سبب العجز'), 'كسر');
        await page.press('تأكيد الاستلام');
        const sent = http.expectOne(RECEIVE);
        expect(sent.request.body).toEqual({ lines: [{ lineId: 'line-2', receivedQty: 10 }], shortfallReason: 'كسر' });
        sent.flush({ id: DOC_ID, number: 'ST-2026-0002', status: 'Submitted' });
        await answer(detail({ docType: 'StockTransfer', targetWarehouseId: BRANCH, status: 'Submitted' }));
        expect(page.byId('doc-receive-dialog')).toBeNull();
      });

      it('is open at once when the list asked for it', async () => {
        await open(KEEPER, onWay, effect(), { receive: true });
        expect(page.byId('doc-receive-dialog')).not.toBeNull();
      });
    });

    it('cancelling asks for its reason', async () => {
      await open(KEEPER, detail({ status: 'Submitted' }, { allowedActions: ['cancel'] }));
      await page.press('إلغاء المستند');
      http.expectNone(`/api/inventory/stock-issues/${DOC_ID}/cancel`);
      await page.type(page.field('سبب الإلغاء'), 'صُرف مرتين');
      await page.press('إلغاء المستند');
      const sent = http.expectOne(`/api/inventory/stock-issues/${DOC_ID}/cancel`);
      expect(sent.request.body).toEqual({ reason: 'صُرف مرتين' });
      sent.flush({ id: DOC_ID, number: 'SI-2026-0007', status: 'Cancelled' });
      await answer(detail({ status: 'Cancelled' }, { cancelReason: 'صُرف مرتين' }));
      expect(words(page.byId('doc-status'))).toBe('ملغى');
    });

    it('a reason longer than the server keeps is said before it is sent, and the server\'s refusal stays with the document', async () => {
      await open(KEEPER, detail({ status: 'Submitted' }, { allowedActions: ['cancel', 'return'] }));
      await page.press('إلغاء المستند');
      await page.type(page.field('سبب الإلغاء'), 'س'.repeat(501));
      await page.press('إلغاء المستند');
      http.expectNone(`/api/inventory/stock-issues/${DOC_ID}/cancel`);
      expect(words(page.byId('reason-window'))).toContain('السبب 500 حرف على الأكثر، وكتبت 501.');
      await page.type(page.field('سبب الإلغاء'), 'صُرف مرتين');
      await page.press('إلغاء المستند');
      const why = refusal('Doc.HasReturns', 'يوجد مرتجع منفَّذ على هذا المستند؛ ألغِه أولًا.');
      http.expectOne(`/api/inventory/stock-issues/${DOC_ID}/cancel`).flush(why.body, why.options);
      await answer(detail({ status: 'Submitted' }, { allowedActions: ['cancel', 'return'] }));
      expect(words(page.byId('doc-error'))).toBe('يوجد مرتجع منفَّذ على هذا المستند؛ ألغِه أولًا.');
      expect(words(page.byId('doc-status'))).toBe('منفَّذ');
    });

    it('«إنشاء مرتجع» opens a return to type; nothing is made yet', async () => {
      await open(KEEPER, detail({ status: 'Submitted' }, { allowedActions: ['return'] }));
      const go = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      await page.press('إنشاء مرتجع');
      http.expectNone(`/api/inventory/stock-issues/${DOC_ID}/return`);
      expect(go).toHaveBeenCalledWith(['/inventory/documents/new'], { queryParams: { returnOf: DOC_ID } });
    });

    it('«تعديل في نسخة جديدة» of a cancelled document opens the form of the copy it makes', async () => {
      await open(KEEPER, detail({ status: 'Cancelled' }, { allowedActions: ['amend'] }));
      const go = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      await page.press('تعديل في نسخة جديدة');
      http.expectOne(`/api/inventory/stock-issues/${DOC_ID}/amend`).flush({ id: 'made', number: 'SI-2026-0009', status: 'Draft' });
      await settle();
      expect(go).toHaveBeenCalledWith(['/inventory/documents', 'made'], { queryParams: { edit: '1' } });
    });

    it('a cancelled document that has its copy leads to it, and makes no second one', async () => {
      await open(KEEPER, detail({ status: 'Cancelled' }, { cancelReason: 'صُرف مرتين', amendedById: 'made' }));
      expect(facts()).toMatchObject({ 'صُحِّح في': 'فتح النسخة الجديدة' });
      expect(page.all('[data-testid="doc-facts"] a').map((a) => a.getAttribute('href'))).toEqual(['/inventory/documents/made']);
      expect(steps()).toEqual([]);
    });

    it('deleting a draft is asked once more, then its window is done', async () => {
      await open(KEEPER, detail({}, { allowedActions: ['delete'] }));
      let gone = 0;
      fixture.componentInstance.deleted.subscribe(() => gone++);
      await page.press('حذف المسودة');
      http.expectNone({ method: 'DELETE', url: `/api/inventory/stock-issues/${DOC_ID}` });
      await page.press('حذف المسودة');
      http.expectOne({ method: 'DELETE', url: `/api/inventory/stock-issues/${DOC_ID}` }).flush(null);
      await settle();
      expect(gone).toBe(1);
    });
  });

  describe('its attachments', () => {
    const proof = { id: 'a1', kind: 'Proof', originalName: 'proof.png', contentType: 'image/png', sizeBytes: 10, uploadedByEmployeeId: 'e1', uploadedAtUtc: '2026-12-25T08:00:00Z' };
    const FILES = `/api/inventory/stock-issues/${DOC_ID}/attachments`;

    it('a draft to a family takes its proof of receipt', async () => {
      await open(KEEPER, detail());
      const input = root().querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, 'files', { value: [new File(['x'], 'proof.png', { type: 'image/png' })] });
      input.dispatchEvent(new Event('change'));
      await settle();
      const sent = http.expectOne({ method: 'POST', url: FILES });
      expect((sent.request.body as FormData).get('kind')).toBe('Proof');
      sent.flush({ id: 'a1' });
      await answer(detail({}, { attachments: [proof] }));
      expect(words(page.byId('doc-attachments'))).toContain('إثبات استلام · proof.png');
      await page.press('إزالة');
      http.expectOne({ method: 'DELETE', url: `${FILES}/a1` }).flush(null);
      await answer(detail());
      expect(words(page.byId('doc-attachments'))).not.toContain('proof.png');
    });

    it('who may only see it downloads what is there, and has nothing to add', async () => {
      await open(VIEW, detail({}, { attachments: [proof] }));
      expect(page.buttons()).toContain('تنزيل');
      expect(page.buttons()).not.toContain('إزالة');
      expect(root().querySelector('input[type="file"]')).toBeNull();
      await open(VIEW, detail());
      expect(page.byId('doc-attachments')).toBeNull();
    });
  });

  it('the needs it was made for, a hidden one without its name', async () => {
    await open(VIEW, detail({}, { needs: [{ id: null, number: null, hidden: true }] }));
    expect(words(page.byId('need-chip-hidden'))).toBe('احتياج محجوب');
    await open(VIEW, detail({}, { needs: [{ id: 'n1', number: 'NED-0009', hidden: false }] }));
    expect(words(page.byId('need-chip'))).toBe('احتياج NED-0009');
  });

  it('one that is not there, or not the reader\'s, says so; a failed read is tried again', async () => {
    await open(VIEW, detail());
    fixture.componentRef.setInput('documentId', 'other');
    await settle();
    http.expectOne('/api/inventory/documents/other').flush(null, { status: 404, statusText: 'x' });
    await settle();
    expect(words(root())).toContain('المستند غير موجود أو خارج صلاحياتك.');

    fixture.componentRef.setInput('documentId', DOC_ID);
    await settle();
    http.expectOne(DOC_URL).flush(null, { status: 500, statusText: 'x' });
    await settle();
    await page.press('إعادة المحاولة');
    await answer(detail());
    expect(words(root())).toContain('SI-2026-0007');
  });
});
