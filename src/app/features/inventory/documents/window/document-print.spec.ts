import { HttpTestingController } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { inject, type Provider } from '@angular/core';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentDetail } from '@data/inventory/models/document.model';
import { OrganizationLetterheadStore } from '@data/reference/organization-letterhead.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { AMS_PRINT_LETTERHEAD } from '@ui/print-page/print-letterhead';
import { GETS_A_PDF, onDevice, PRINTS_ITSELF } from '@util/apple-device.fixture';
import { fileToSave } from '@util/file-to-save';
import { BRANCH, CHAIR, DOC_ID, DOC_URL, FAMILY, KEEPER, MAIN, MANAGER, VENDOR, VIEW, detail, documentProviders, effect, line, oil, reader, screen, words } from '../document.fixture';
import { DocumentWindow } from './document-window';

describe('Printing a stock document', () => {
  let fixture: ComponentFixture<DocumentWindow>;
  let http: HttpTestingController;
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

  async function open(held: readonly string[], d: DocumentDetail, real: readonly Provider[] = []): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...documentProviders(held), ...real] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DocumentWindow);
    fixture.componentRef.setInput('documentId', d.header.id);
    await settle();
    http.expectOne({ method: 'GET', url: DOC_URL }).flush(d);
    await settle();
    http.match((r) => r.url.endsWith('/preview')).forEach((r) => r.flush(effect()));
    await settle();
  }

  it.each([
    ['Submitted', true],
    ['Draft', false],
    ['InTransit', false],
    ['Cancelled', false],
  ] as const)('a document that is %s offers «طباعة»: %s', async (status, offered) => {
    await open(KEEPER, detail({ status }));
    expect(page.buttons().includes('طباعة')).toBe(offered);
  });

  /** The sheet as it is read on paper. */
  const sheet = (): HTMLElement => page.byId('doc-sheet')!;
  const from = (): string => words(page.byId('sheet-from'));
  const to = (): string => words(page.byId('sheet-to'));

  it('the sheet has the letterhead, the type, the number, the date, from and to, and the items with their units', async () => {
    await open(KEEPER, detail({ status: 'Submitted' }));
    const paper = words(sheet());
    expect(paper).toContain('جمعية رواد للأعمال الخيرية');
    expect(words(sheet().querySelector('.ams-print__title'))).toBe('صرف');
    expect(paper).toContain('SI-2026-0007');
    expect(paper).toContain('25/12/2026');
    expect(from()).toBe('المخزن الرئيسي');
    expect(to()).toBe('سعاد علي');
    expect(page.table('sheet-lines')).toEqual([
      ['م', 'الصنف', 'الكمية'],
      ['1', 'أرز RICE-01', '2 شيكارة 50 كجم'],
      ['2', 'زيت OIL-01', '12 كجم'],
    ]);
  });

  const receipt = { docType: 'PurchaseReceipt', status: 'Submitted', sourceWarehouseId: null, targetWarehouseId: MAIN, issueTo: null, familyId: null, receiptKind: 'Purchase', supplierId: VENDOR } as const;
  const count = { docType: 'StockAdjustment', status: 'Submitted', sourceWarehouseId: null, targetWarehouseId: MAIN, issueTo: null, familyId: null, reason: 'جرد دوري' } as const;
  const internal = { status: 'Submitted', issueTo: 'Internal', familyId: null } as const;

  it.each([
    ['a receipt', receipt, 'مورد الحبوب', 'المخزن الرئيسي'],
    ['its return', { ...receipt, isReturn: true, receiptKind: null, sourceWarehouseId: MAIN, targetWarehouseId: null }, 'المخزن الرئيسي', 'مورد الحبوب'],
    ['an issue for internal use', { ...internal, reason: 'نظافة المقر' }, 'المخزن الرئيسي', 'نظافة المقر'],
    ['an issue to the kitchen', { ...internal, issueTo: 'Kitchen', reason: 'وجبات' }, 'المخزن الرئيسي', 'المطبخ'],
    ['an issue to a sponsor', { ...internal, issueTo: 'Sponsor', supplierId: VENDOR }, 'المخزن الرئيسي', 'مورد الحبوب'],
    ['the return of a family issue', { status: 'Submitted', isReturn: true, issueTo: null, sourceWarehouseId: null, targetWarehouseId: MAIN }, 'سعاد علي', 'المخزن الرئيسي'],
    ['the return of an internal issue', { ...internal, isReturn: true, issueTo: null, sourceWarehouseId: null, targetWarehouseId: MAIN }, 'استخدام داخلي', 'المخزن الرئيسي'],
    ['a transfer', { ...internal, docType: 'StockTransfer', issueTo: null, targetWarehouseId: BRANCH }, 'المخزن الرئيسي', 'مخزن الفرع'],
    ['a count', count, 'العدّ الفعلي', 'المخزن الرئيسي'],
    ['an opening balance', { ...count, docType: 'OpeningBalance', reason: null }, 'الأرصدة القائمة', 'المخزن الرئيسي'],
  ] as const)('%s says where the goods come from and where they go', async (_name, header, source, target) => {
    await open(MANAGER, detail(header));
    expect([from(), to()]).toEqual([source, target]);
  });

  it('a count has the balance, what was counted and the difference, and why it was made', async () => {
    await open(MANAGER, detail(count, { lines: [oil({ systemQty: 14, countedQty: 12, difference: -2 }), line({ systemQty: 50 })] }));
    expect(page.table('sheet-lines')).toEqual([
      ['م', 'الصنف', 'الرصيد', 'المعدود', 'الفرق'],
      ['1', 'زيت OIL-01', '14 كجم', '12 كجم', '-2 كجم'],
      ['2', 'أرز RICE-01', '50 كجم', 'لم يُعدّ', '—'],
    ]);
    expect(words(sheet())).toContain('السبب جرد دوري');
  });

  it('a transfer that came short has what was sent, what came, and why less', async () => {
    await open(KEEPER, detail(
      { docType: 'StockTransfer', status: 'Submitted', issueTo: null, familyId: null, targetWarehouseId: BRANCH },
      { twoStep: true, shortfallReason: 'كسر في الطريق', lines: [oil({ receivedQty: 10, shortfall: 2 })] },
    ));
    expect(page.table('sheet-lines')).toEqual([['م', 'الصنف', 'أُرسل', 'استُلم'], ['1', 'زيت OIL-01', '12 كجم', '10 كجم']]);
    expect(words(sheet())).toContain('سبب العجز كسر في الطريق');
  });

  it('a receipt has the number of the paper it came with', async () => {
    await open(MANAGER, detail(receipt, { referenceNumber: 'F-88' }));
    expect(words(sheet())).toContain('رقم مرجعي F-88');
  });

  describe('prices', () => {
    const SEES_PRICES = [...MANAGER, 'Inventory.Reports.View'];
    const priced = { lines: [oil({ rate: 30 }), line({ rate: 200 })] };

    it('a receipt shows them, with their total, to a person who may see them', async () => {
      await open(SEES_PRICES, detail(receipt, priced));
      expect(page.table('sheet-lines')).toEqual([
        ['م', 'الصنف', 'الكمية', 'سعر الوحدة', 'القيمة'],
        ['1', 'زيت OIL-01', '12 كجم', '30.00 ج.م.', '360.00 ج.م.'],
        ['2', 'أرز RICE-01', '2 شيكارة 50 كجم', '200.00 ج.م.', '400.00 ج.م.'],
        ['الإجمالي', '760.00 ج.م.'],
      ]);
    });

    it.each([
      ['a receipt, for a person who may not see them', MANAGER, receipt],
      ['the return of a receipt', SEES_PRICES, { ...receipt, isReturn: true, sourceWarehouseId: MAIN, targetWarehouseId: null }],
      ['an opening balance', SEES_PRICES, { ...count, docType: 'OpeningBalance' }],
      ['an issue', SEES_PRICES, { status: 'Submitted' }],
      ['a transfer', SEES_PRICES, { ...internal, docType: 'StockTransfer', issueTo: null, targetWarehouseId: BRANCH }],
    ] as const)('%s: none on the sheet, though the answer has them', async (_name, held, header) => {
      await open(held, detail(header, priced));
      expect(page.table('sheet-lines')[0]).toEqual(['م', 'الصنف', 'الكمية']);
      expect(words(sheet())).not.toContain('ج.م.');
    });
  });

  it('the serial numbers of the devices stand under their item, for a receipt as they were typed and for a transfer as its devices have them', async () => {
    const chair = { itemId: CHAIR, itemCode: 'CHAIR-01', itemNameAr: 'كرسي متحرك', isLendable: true, qty: 2, stockQty: 2 };
    await open(KEEPER, detail(receipt, { lines: [oil({ ...chair, serialNumbers: ['SN-1', 'SN-2'] }), line()] }));
    expect(page.table('sheet-lines')).toEqual([
      ['م', 'الصنف', 'الكمية'],
      ['1', 'كرسي متحرك CHAIR-01', '2 كجم'],
      ['', 'الأرقام التسلسلية: SN-1، SN-2'],
      ['2', 'أرز RICE-01', '2 شيكارة 50 كجم'],
    ]);
    await open(KEEPER, detail({ ...internal, docType: 'StockTransfer', issueTo: null, targetWarehouseId: BRANCH }, { lines: [oil({ ...chair, unitIds: ['u1', 'u2'], unitSerials: ['SN-7', 'SN-9'] })] }));
    expect(page.table('sheet-lines').slice(2)).toEqual([['', 'الأرقام التسلسلية: SN-7، SN-9']]);
  });

  it('the notes of the document come after its items; a document with none has no place for them', async () => {
    await open(KEEPER, detail({ status: 'Submitted' }, { notes: 'تسليم على دفعتين' }));
    expect(words(page.byId('sheet-notes'))).toBe('ملاحظات: تسليم على دفعتين');
    expect(page.byId('sheet-lines')!.compareDocumentPosition(page.byId('sheet-notes')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await open(KEEPER, detail({ status: 'Submitted' }));
    expect(page.byId('sheet-notes')).toBeNull();
    expect(words(sheet())).not.toContain('ملاحظات');
  });

  it('both sides sign one sheet: «سلَّم» and «استلم», each with a name and a signature', async () => {
    await open(KEEPER, detail({ status: 'Submitted' }));
    expect(words(sheet()).replace(/[_ ]+/g, ' ')).toMatch(/سلَّم الاسم: التوقيع: استلم الاسم: التوقيع: ?$/);
  });

  describe('the names, read from the server', () => {
    const READS = [...KEEPER, 'Inventory.Warehouses.View', 'Inventory.Beneficiaries.View'];
    const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
    const LISTS: Readonly<Record<string, unknown>> = {
      warehouses: [{ id: MAIN, code: 'W1', nameAr: 'المخزن الرئيسي', isActive: true }],
      families: [{ id: FAMILY, familyNumber: 'BEN_000007', nameAr: 'سعاد علي', isActive: true, status: 'Active' }],
      uoms: [{ id: 'kg', nameAr: 'كجم', allowsFractions: true, isActive: true }, { id: 'bag', nameAr: 'شيكارة', allowsFractions: false, isActive: true }],
      letterhead: { nameAr: 'جمعية الاختبار', nameLatin: null, ministryAr: null, ministryLatin: null, registrationNo: null, registrationYear: null, address: null, phone: null },
    };
    /** What was on the paper each time the browser was asked to print. */
    let papers: string[];
    const press = () => page.press('طباعة');
    const answers = async (name: string, status = 200): Promise<void> => {
      const asked = http.match((r) => r.url.endsWith(`/${name}`));
      expect(asked.length, name).toBeGreaterThan(0);
      asked.forEach((r) => (status === 200 ? r.flush(LISTS[name] as never) : r.flush(null, { status, statusText: 'x' })));
      await settle();
    };

    const openAs = (held: readonly string[]) =>
      open(held, detail({ status: 'Submitted' }), [ReferenceStore, { provide: AMS_PRINT_LETTERHEAD, useFactory: () => inject(OrganizationLetterheadStore).print }]);

    beforeEach(async () => {
      papers = [];
      vi.spyOn(window, 'print').mockImplementation(() => void papers.push(words(sheet())));
      await openAs(READS);
    });

    it('who may not read a name prints without it: «—», and nothing is asked that would be refused', async () => {
      await openAs(VIEW);
      await press();
      for (const name of ['uoms', 'letterhead']) await answers(name);
      expect(http.match(() => true).map((r) => r.request.url)).toEqual([]);
      expect(papers).toHaveLength(1);
      expect([from(), to()]).toEqual(['—', '—']);
    });

    it('it prints once, when every name and the saved letterhead are there', async () => {
      await press();
      for (const name of Object.keys(LISTS)) {
        expect(papers, `before ${name}`).toEqual([]);
        await answers(name);
      }
      expect(papers).toHaveLength(1);
      for (const said of ['جمعية الاختبار', 'المخزن الرئيسي', 'سعاد علي', '2 شيكارة 50 كجم']) expect(papers[0]).toContain(said);
      expect(papers[0]).not.toMatch(GUID);
    });

    it('a name that does not come stops it, says so, and is asked for again on the next press', async () => {
      await press();
      for (const name of ['warehouses', 'uoms', 'letterhead']) await answers(name);
      await answers('families', 500);
      expect(papers).toEqual([]);
      expect(words(page.byId('doc-error'))).toBe('تعذّر تحميل الأسماء، فلم يُطبع المستند. أعد المحاولة.');
      await press();
      await answers('families');
      expect(papers).toHaveLength(1);
      expect(papers[0]).toContain('سعاد علي');
      expect(page.byId('doc-error')).toBeNull();
    });

    describe('on a device that gets a PDF', () => {
      const EXPORT = { method: 'POST', url: '/api/inventory/documents/export' };
      let restore: () => void;
      const on = (device: (typeof GETS_A_PDF)[number][0], fromHomeScreen = false): void => void ({ restore } = onDevice(device, { fromHomeScreen }));
      const pdf = (): Blob => new Blob(['%PDF'], { type: 'application/pdf' });
      const printButton = () => page.byId('doc-print')!.querySelector('button')!;
      afterEach(() => {
        restore();
        vi.unstubAllGlobals();
        fileToSave.set(null);
      });

      it.each(GETS_A_PDF)('%s, from the home screen %s: the server makes the sheet, so no name is waited for; it is asked for once', async (...device) => {
        on(...device);
        await press();
        // The names are still on their way: nothing answered them.
        const asked = http.expectOne(EXPORT);
        expect(asked.request.body).toEqual({ ids: [DOC_ID], format: 'pdf' });
        expect(printButton().disabled).toBe(true);
        asked.flush(pdf(), { headers: { 'Content-Disposition': 'attachment; filename=SI-2026-0007.pdf' } });
        await settle();
        expect([fileToSave()?.use, fileToSave()?.file.name, papers]).toEqual(['print', 'SI-2026-0007.pdf', []]);
        expect(printButton().disabled).toBe(false);
      });

      it('a refused one says the server’s sentence beside the button, until the next press', async () => {
        on('iPhone');
        await press();
        const refused = new Blob([JSON.stringify({ title: 'x', status: 409, detail: 'المستند غير منفَّذ.' })], { type: 'application/problem+json' });
        http.expectOne(EXPORT).flush(refused, { status: 409, statusText: 'x' });
        await settle();
        expect([words(page.byId('doc-error')), fileToSave()]).toEqual(['المستند غير منفَّذ.', null]);
        await press();
        expect(page.byId('doc-error')).toBeNull();
        http.expectOne(EXPORT).flush(pdf());
        await settle();
        expect(fileToSave()?.use).toBe('print');
      });

      it('another document is on screen when it comes: it is dropped', async () => {
        on('iPhone');
        await press();
        fixture.componentRef.setInput('documentId', '0193a000-0000-7000-8000-000000000238');
        await settle();
        http.expectOne(EXPORT).flush(pdf());
        await settle();
        expect(fileToSave()).toBeNull();
      });

      it.each(PRINTS_ITSELF)('%s, from the home screen %s: the browser prints the sheet with its names, and no file is asked for', async (...device) => {
        on(...device);
        await press();
        for (const name of Object.keys(LISTS)) await answers(name);
        http.expectNone(EXPORT);
        expect([papers.length, fileToSave()]).toEqual([1, null]);
        expect(papers[0]).toContain('سعاد علي');
      });
    });
  });

  it.each(['Draft', 'Submitted', 'InTransit', 'Cancelled'] as const)('a document that is %s can be exported from its window', async (status) => {
    await open(KEEPER, detail({ status }));
    await page.press('تصدير');
    await page.press('بي دي إف');
    expect(http.expectOne('/api/inventory/documents/export').request.body).toEqual({ ids: [DOC_ID], format: 'pdf' });
  });
});
