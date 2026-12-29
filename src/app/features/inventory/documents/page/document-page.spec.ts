import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DocumentDetail } from '@data/inventory/models/document.model';
import { DocumentFormPage } from '../form/document-form-page';
import { DOC_ID, DOC_URL, KEEPER, MAIN, VENDOR, detail, documentProviders, effect, oil, reader, screen, words } from '../document.fixture';
import { DocumentPage } from './document-page';

const PAGE = `/inventory/documents/${DOC_ID}`;

describe('DocumentPage: a stock document as a page', () => {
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

  async function answer(d: DocumentDetail): Promise<void> {
    await settle();
    http.match(DOC_URL).forEach((r) => r.flush(d));
    await settle();
    http.match((r) => r.url.endsWith('/preview')).forEach((r) => r.flush(effect()));
    http.match((r) => r.url.endsWith('/uoms')).forEach((r) => r.flush([]));
    await settle();
  }

  async function open(address: string, d?: DocumentDetail): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'inventory/documents/new', component: DocumentFormPage },
          { path: 'inventory/documents/:id', component: DocumentPage },
          { path: 'inventory/documents', children: [] },
        ]),
        ...documentProviders(KEEPER),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create(address);
    if (d) await answer(d);
  }

  it('is the content of its window, with the way back to its list', async () => {
    await open(PAGE, detail({}, { allowedActions: ['edit', 'submit'] }));
    expect(words(page.byId('record-name'))).toBe('صرف');
    expect(page.byId('record-back')?.getAttribute('href')).toBe('/inventory/documents?tab=si');
    expect(page.table('doc-lines')).toHaveLength(3);
    expect(page.byId('doc-effect')).not.toBeNull();
    expect(page.buttons().filter((b) => ['صرف', 'تعديل'].includes(b))).toEqual(['صرف', 'تعديل']);
    expect(root().querySelector('[role="dialog"]')).toBeNull();
  });

  it('«تعديل» opens the form of the draft', async () => {
    await open(PAGE, detail({}, { allowedActions: ['edit'] }));
    await page.press('تعديل');
    expect(url()).toBe(`${PAGE}?edit=1`);
    await answer(detail({}, { allowedActions: ['edit'] }));
    expect(page.byId('doc-save')).not.toBeNull();
    expect(page.byId('doc-attachments')).not.toBeNull();
    expect(page.byId('doc-effect')).not.toBeNull();
  });

  it('the address of the form shows the document itself once it cannot be edited', async () => {
    await open(`${PAGE}?edit=1`, detail({ status: 'Submitted' }));
    expect(url()).toBe(PAGE);
    await answer(detail({ status: 'Submitted' }));
    expect(words(page.byId('doc-status'))).toBe('منفَّذ');
    expect(page.byId('doc-save')).toBeNull();
  });

  describe('ticket 249: the prices of a receipt, for «أمين المخزن»', () => {
    const receipt = { docType: 'PurchaseReceipt', number: 'PR-2026-0004', sourceWarehouseId: null, targetWarehouseId: MAIN, issueTo: null, familyId: null, receiptKind: 'Purchase', supplierId: VENDOR } as const;
    const PRICE = 'input[aria-label="سعر الوحدة"]';

    it('are on the draft the reader may edit, and a save sends back what was not touched', async () => {
      await open(`${PAGE}?edit=1`, detail(receipt, { allowedActions: ['edit'], lines: [oil({ rate: 30 }), oil({ id: 'line-3', rate: 5 })] }));
      expect(page.all<HTMLInputElement>(PRICE).map((i) => i.value)).toEqual(['30', '5']);
      await page.type(page.all<HTMLInputElement>(PRICE)[1], '7');
      await page.press('حفظ');
      http.expectOne({ method: 'PUT', url: `/api/inventory/purchase-receipts/${DOC_ID}` }).flush(null, { headers: { ETag: '"12"' } });
      await settle();
      const sent = http.expectOne({ method: 'PUT', url: `/api/inventory/purchase-receipts/${DOC_ID}/lines` });
      expect((sent.request.body as { lines: { rate: number }[] }).lines.map((l) => l.rate)).toEqual([30, 7]);
    });

    it('a return has none to type: its total is not 0', async () => {
      await open(`${PAGE}?edit=1`, detail({ ...receipt, isReturn: true }, { allowedActions: ['edit'], lines: [oil()] }));
      expect(page.byId('doc-save')).not.toBeNull();
      expect(words(root().querySelector('.stickybar__totals'))).toBe('');
    });
  });

  it('a deleted draft goes back to its list', async () => {
    await open(PAGE, detail({}, { allowedActions: ['delete'] }));
    await page.press('حذف المسودة');
    await page.press('حذف المسودة');
    http.expectOne({ method: 'DELETE', url: `/api/inventory/stock-issues/${DOC_ID}` }).flush(null);
    await settle();
    expect(url()).toBe('/inventory/documents');
  });

  it('a new document stays in the form after its first save, and finishing it shows the document', async () => {
    await open(`/inventory/documents/new?type=StockIssue&issueTo=Internal&reason=x&sourceWarehouseId=${MAIN}`);
    await settle();
    await page.press('حفظ');
    http.expectOne({ method: 'POST', url: '/api/inventory/stock-issues' }).flush({ id: DOC_ID, number: 'SI-2026-0007', status: 'Draft' });
    await answer(detail({}, { allowedActions: ['edit', 'submit'] }));
    expect(url()).toBe(`${PAGE}?edit=1`);
    await page.press('صرف');
    http.expectOne(`/api/inventory/stock-issues/${DOC_ID}/submit`).flush({ id: DOC_ID, number: 'SI-2026-0007', status: 'Submitted' });
    await answer(detail({ status: 'Submitted' }));
    expect(url()).toBe(PAGE);
    expect(words(page.byId('doc-status'))).toBe('منفَّذ');
  });
});
