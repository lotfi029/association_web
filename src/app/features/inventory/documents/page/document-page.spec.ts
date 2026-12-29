import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentDetail } from '@data/inventory/models/document.model';
import { DraftPage } from '../draft/draft-page';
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
    http.match((r) => r.method === 'GET' && r.url.endsWith('/preview')).forEach((r) => r.flush(effect()));
    http.match((r) => r.url.endsWith('/uoms')).forEach((r) => r.flush([]));
    await settle();
  }

  /** The form asks what it would do once the typing stops. */
  async function effectAnswered(): Promise<void> {
    const asked = await vi.waitFor(async () => {
      await settle();
      return http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/preview'));
    }, { timeout: 10_000, interval: 50 });
    asked.flush(effect());
    await settle();
  }

  async function open(address: string, d?: DocumentDetail): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'inventory/documents/new', component: DraftPage },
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
    expect(page.buttons()).toContain('حفظ كمسودة');
    expect(page.byId('doc-attachments')).not.toBeNull();
    await effectAnswered();
    expect(page.byId('doc-effect')).not.toBeNull();
  });

  it('the address of the form shows the document itself once it cannot be edited', async () => {
    await open(`${PAGE}?edit=1`, detail({ status: 'Submitted' }));
    expect(url()).toBe(PAGE);
    await answer(detail({ status: 'Submitted' }));
    expect(words(page.byId('doc-status'))).toBe('منفَّذ');
    expect(page.byId('draft-page')).toBeNull();
  });

  describe('ticket 249: the prices of a receipt, for «أمين المخزن»', () => {
    const receipt = { docType: 'PurchaseReceipt', number: 'PR-2026-0004', sourceWarehouseId: null, targetWarehouseId: MAIN, issueTo: null, familyId: null, receiptKind: 'Purchase', supplierId: VENDOR } as const;

    it('are on the draft the reader may edit, and a save sends back what was not touched', async () => {
      await open(`${PAGE}?edit=1`, detail(receipt, { allowedActions: ['edit'], lines: [oil({ rate: 30 }), oil({ id: 'line-3', rate: 5 })] }));
      expect([0, 1].map((n) => page.field('سعر الوحدة', n).value)).toEqual(['30', '5']);
      await page.type(page.field('سعر الوحدة', 1), '7');
      await page.press('حفظ كمسودة');
      http.expectOne({ method: 'PUT', url: `/api/inventory/purchase-receipts/${DOC_ID}` }).flush(null, { headers: { ETag: '"12"' } });
      await settle();
      const sent = http.expectOne({ method: 'PUT', url: `/api/inventory/purchase-receipts/${DOC_ID}/lines` });
      expect((sent.request.body as { lines: { rate: number }[] }).lines.map((l) => l.rate)).toEqual([30, 7]);
    });

    it('a return has none to type: its total is not 0', async () => {
      const back = detail({ ...receipt, isReturn: true, returnAgainstId: 'first', sourceWarehouseId: MAIN, targetWarehouseId: null }, { allowedActions: ['edit'], lines: [oil()] });
      await open(`${PAGE}?edit=1`, back);
      http.expectOne('/api/inventory/documents/first').flush(detail({ ...receipt, id: 'first' }, { lines: [oil({ leftToReturn: 12 })] }));
      await settle();
      expect(page.buttons()).toContain('حفظ كمسودة');
      expect(words(root())).not.toContain('سعر الوحدة');
      expect(page.byId('draft-total')).toBeNull();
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

  it('a new document that is saved as a draft is shown, and is finished there', async () => {
    await open(`/inventory/documents/new?type=StockIssue&issueTo=Internal&reason=x&sourceWarehouseId=${MAIN}`);
    await settle();
    await page.press('حفظ كمسودة');
    http.expectOne({ method: 'POST', url: '/api/inventory/stock-issues' }).flush({ id: DOC_ID, number: 'SI-2026-0007', status: 'Draft' });
    await answer(detail({}, { allowedActions: ['edit', 'submit'] }));
    expect(url()).toBe(PAGE);
    await answer(detail({}, { allowedActions: ['edit', 'submit'] }));
    await page.press('صرف');
    http.expectOne(`/api/inventory/stock-issues/${DOC_ID}/submit`).flush({ id: DOC_ID, number: 'SI-2026-0007', status: 'Submitted' });
    await answer(detail({ status: 'Submitted' }));
    expect(url()).toBe(PAGE);
    expect(words(page.byId('doc-status'))).toBe('منفَّذ');
  });
});
