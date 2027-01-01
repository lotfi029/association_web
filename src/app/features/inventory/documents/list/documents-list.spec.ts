import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DocAction, DocumentSummary } from '@data/inventory/models/document.model';
import { ScopeStore } from '@data/reference/scope.store';
import { BRANCH, DOC_ID, FAMILY, OIL, KEEPER, MAIN, MANAGER, VENDOR, VIEW, detail, documentProviders, effect, oil, reader, screen, summary, words } from '../document.fixture';
import { DocumentsListPage } from './documents-list';

const ALL = '/api/inventory/documents';
const READY = summary({ id: DOC_ID, nextAction: 'submit' });
const SHORT = summary({ id: 'short', number: 'SI-2026-0008', blockedReason: 'الرصيد غير كافٍ من RICE-01 أرز في المخزن الرئيسي: المتاح 10، والمطلوب 50.', nextAction: 'edit', lineCount: 1 });
const WAY = summary({
  id: 'way', number: 'ST-2026-0002', docType: 'StockTransfer', status: 'InTransit', targetWarehouseId: BRANCH, issueTo: null, familyId: null, nextAction: 'receive', lineCount: 12,
});
const DONE = summary({
  id: 'done', number: 'PR-2026-0004', docType: 'PurchaseReceipt', status: 'Submitted', sourceWarehouseId: null, targetWarehouseId: MAIN, issueTo: null, familyId: null,
  receiptKind: 'Purchase', supplierId: VENDOR, lineCount: 3,
});

describe('DocumentsListPage: the stock documents', () => {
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

  /** Answers every read of a list on its way: the rows of the one on screen, and only the count of the other one. */
  async function answer(waiting: readonly DocumentSummary[], all: readonly DocumentSummary[]): Promise<TestRequest[]> {
    await settle();
    const asked = http.match((r) => r.method === 'GET' && /^\/api\/inventory\/(documents|purchase-receipts|stock-[a-z]+|opening-balances)$/.test(r.url));
    for (const r of asked) {
      const rows = r.request.params.get('waiting') === 'true' ? waiting : all;
      r.flush(rows, { headers: { 'X-Total-Count': String(rows.length) } });
    }
    await settle();
    return asked;
  }
  /** The read of the rows on screen: the other one asks for a single row. */
  const rowsRead = (asked: readonly TestRequest[]) => asked.find((r) => r.request.params.get('pageSize') !== '1')!.request;
  const query = (asked: readonly TestRequest[]): Record<string, string> => {
    const { params } = rowsRead(asked);
    return Object.fromEntries(params.keys().filter((k) => k !== 'page' && k !== 'pageSize').map((k) => [k, params.get(k)!]));
  };

  const WAITING = [READY, SHORT, WAY];
  async function open(held: readonly string[], address = '', waiting: readonly DocumentSummary[] = WAITING, all: readonly DocumentSummary[] = [...WAITING, DONE]): Promise<TestRequest[]> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'inventory/documents', component: DocumentsListPage }, { path: 'inventory/documents/:id', children: [] }]),
        ...documentProviders(held),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create(`/inventory/documents${address}`);
    return answer(waiting, all);
  }

  const lists = (): string[] => page.all('.ams-list__pick').map(words);
  const numbers = (): string[] => page.all('[data-row-id] bdi').map(words).filter((t) => /^[A-Z]{2}-/.test(t));
  const on = (): string => words(page.all('.ams-list__pick.is-on')[0]);

  it('opens on what waits for an action, beside «الكل», each with its count', async () => {
    const asked = await open(KEEPER);
    expect(query(asked)).toEqual({ waiting: 'true' });
    expect(rowsRead(asked).url).toBe(ALL);
    expect(lists()).toEqual(['تنتظر إجراء 3', 'الكل 4']);
    expect(on()).toBe('تنتظر إجراء 3');
    expect(numbers()).toEqual(['SI-2026-0007', 'SI-2026-0008', 'ST-2026-0002']);
    await page.press('الكل 4');
    expect(query(await answer(WAITING, [...WAITING, DONE]))).toEqual({});
    expect(numbers()).toContain('PR-2026-0004');
    expect(url()).toBe('/inventory/documents?list=all');
  });

  it('every tab is its own type, and opens on what waits for an action too', async () => {
    const asked = await open(KEEPER, '?tab=all&list=all&q=77');
    expect(query(asked)).toEqual({ search: '77' });
    await harness.navigateByUrl('/inventory/documents?tab=st');
    const next = await answer([WAY], [WAY]);
    expect(rowsRead(next).url).toBe('/api/inventory/stock-transfers');
    expect(query(next)).toEqual({ waiting: 'true' });
    expect(on()).toBe('تنتظر إجراء 1');
  });

  it('a row says what the document is, where, how much, and never an id', async () => {
    await open(MANAGER, '?list=all');
    const cells = page.all('[data-row-id]').map((r) => [...r.querySelectorAll('td, th')].slice(1).map(words)); // after the tick
    expect(cells[0].slice(0, 5)).toEqual(['صرف: سعاد علي SI-2026-0007', 'المخزن الرئيسي', 'صنفان', '25/12/2026', 'مسودة']);
    expect(cells[1][2]).toBe('صنف واحد');
    expect(cells[2].slice(0, 5)).toEqual(['تحويل: مخزن الفرع ST-2026-0002', 'المخزن الرئيسي إلى مخزن الفرع', '12 صنفًا', '25/12/2026', 'في الطريق']);
    expect(cells[3].slice(0, 5)).toEqual(['استلام مشتريات: مورد الحبوب PR-2026-0004', 'المخزن الرئيسي', '3 أصناف', '25/12/2026', 'منفَّذ']);
    expect(words(root())).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
  });

  describe('the last column: what the document waits for, with its button', () => {
    const waits = (): string[] => page.all('[data-testid="doc-wait"]').map(words);

    it('a ready draft, a draft with what is missing, and a transfer on its way', async () => {
      await open(KEEPER);
      expect(waits()).toEqual(['صرف', `إكمال البيانات ${SHORT.blockedReason}`, 'استلام']);
    });

    it('who may take no step still reads what it waits for; a finished one waits for nothing', async () => {
      const none = WAITING.map((d) => ({ ...d, nextAction: null }));
      await open(VIEW, '?list=all', none, [...none, DONE]);
      expect(waits()).toEqual(['ينتظر التنفيذ', SHORT.blockedReason, 'ينتظر الاستلام']);
    });

    const inWindow = async (d = detail({}, { allowedActions: ['submit'] }), id = DOC_ID): Promise<void> => {
      http.expectOne({ method: 'GET', url: `${ALL}/${id}` }).flush(d);
      await settle();
      http.expectOne((r) => r.url.endsWith('/preview')).flush(effect());
      await settle();
    };

    it('its button opens the document, where what it does to the balance shows before it is finished; the list follows', async () => {
      await open(KEEPER);
      await page.press('صرف');
      expect(url()).toBe(`/inventory/documents?open=${DOC_ID}`);
      http.expectNone((r) => r.method === 'POST');
      await inWindow();
      expect(page.byId('doc-effect')).not.toBeNull();
      await page.press('صرف');
      http.expectOne(`/api/inventory/stock-issues/${DOC_ID}/submit`).flush({ id: DOC_ID, number: READY.number, status: 'Submitted' });
      await answer([SHORT, WAY], [{ ...READY, status: 'Submitted' }, SHORT, WAY, DONE]);
      await inWindow(detail({ status: 'Submitted' }));
      expect(lists()).toEqual(['تنتظر إجراء 2', 'الكل 4']);
    });

    it('«استلام» of a transfer opens its receipt at once', async () => {
      await open(KEEPER);
      await page.press('استلام');
      await inWindow(detail({ id: 'way', docType: 'StockTransfer', status: 'InTransit', targetWarehouseId: BRANCH }, { twoStep: true, allowedActions: ['receive'], lines: [oil()] }), 'way');
      expect(page.byId('doc-receive-dialog')).not.toBeNull();
    });

    describe('an address that asks to receive (a notification\'s)', () => {
      const way = (allowedActions: readonly DocAction[]) =>
        detail({ id: 'way', docType: 'StockTransfer', status: 'InTransit', targetWarehouseId: BRANCH }, { twoStep: true, allowedActions, lines: [oil()] });

      it('opens the transfer at its receipt, once: the address no longer asks, so only another press opens it again', async () => {
        await open(KEEPER, '?open=way&do=receive');
        await inWindow(way(['receive']), 'way');
        expect(page.byId('doc-receive-dialog')).not.toBeNull();
        expect(url()).toBe('/inventory/documents?open=way');
        await page.press('إلغاء');
        expect(page.byId('doc-receive-dialog')).toBeNull();
        await harness.navigateByUrl('/inventory/documents?open=way&do=receive'); // the same notification again
        await settle();
        expect(page.byId('doc-receive-dialog')).not.toBeNull();
        expect(url()).toBe('/inventory/documents?open=way');
        http.expectNone((r) => r.method === 'POST');
      });

      it('one that was received meanwhile, or is not this person\'s to receive, opens alone', async () => {
        await open(KEEPER, '?open=way&do=receive');
        await inWindow(way([]), 'way');
        expect(page.byId('doc-receive-dialog')).toBeNull();
        expect(url()).toBe('/inventory/documents?open=way');
      });
    });

    it('«إكمال البيانات» opens the form of the draft', async () => {
      await open(KEEPER);
      await page.press('إكمال البيانات');
      expect(url()).toBe('/inventory/documents/short?edit=1');
    });
  });

  describe('«تصفية»', () => {
    it('holds the status, the dates, the warehouse, the supplier and the family; what is chosen is asked for and stays in the address', async () => {
      await open(KEEPER);
      expect(page.byId('docs-filters')).toBeNull();
      await page.press('تصفية');
      const labels = page.all('[data-testid="docs-filters"] label').map(words);
      expect(labels).toEqual(expect.arrayContaining(['الحالة', 'المخزن', 'المورد أو المتبرع', 'الأسرة', 'من تاريخ', 'إلى تاريخ']));
      await page.type(page.field('المخزن'), MAIN);
      expect(query(await answer(WAITING, [...WAITING, DONE]))).toEqual({ waiting: 'true', warehouseId: MAIN });
      expect(url()).toBe(`/inventory/documents?warehouseId=${MAIN}`);
      expect(words(page.byId('facet-chips'))).toContain('المخزن:المخزن الرئيسي');
    });

    it('a shortcut of the calendar sets both days at once: neither is lost', async () => {
      await open(KEEPER);
      await page.press('تصفية');
      (page.all('[data-testid="docs-filters"] ams-date-range button')[0] as HTMLButtonElement).click();
      await settle();
      [...document.querySelectorAll('button')].find((b) => words(b) === 'هذا الشهر')!.click();
      const asked = query(await answer(WAITING, [...WAITING, DONE]));
      expect([asked['from']?.slice(-2), !!asked['to']]).toEqual(['01', true]);
      expect(url()).toMatch(/from=\d{4}-\d{2}-01&to=\d{4}-\d{2}-\d{2}/);
    });

    it('a finished status is looked for in «الكل»; going back to what waits lets it go', async () => {
      await open(KEEPER);
      await page.press('تصفية');
      await page.type(page.field('الحالة'), 'Submitted');
      expect(query(await answer([], [DONE]))).toEqual({ status: 'Submitted' });
      expect(on()).toBe('الكل 1');
      await page.press(lists()[0]);
      expect(query(await answer(WAITING, [...WAITING, DONE]))).toEqual({ waiting: 'true' });
    });

    it.each([
      [`?supplierId=${VENDOR}`, { supplierId: VENDOR }, 'المورد أو المتبرع:مورد الحبوب'],
      [`?tab=si&familyId=${FAMILY}`, { familyId: FAMILY }, 'الأسرة:سعاد علي'],
      ['?status=Draft', { status: 'Draft' }, 'الحالة:مسودة'],
      [`?tab=pr&itemId=${OIL}`, { itemId: OIL }, 'الصنف:زيت'],
    ])('a link of another page (%s) opens all of what it asks for', async (address, asked, chip) => {
      expect(query(await open(MANAGER, address))).toEqual(asked);
      expect(on()).toMatch(/^الكل/);
      expect(words(page.byId('facet-chips'))).toContain(chip);
    });

    it('an empty list says so, and offers everything when something narrows it', async () => {
      await open(KEEPER, '', [], []);
      expect(words(page.byId('docs-none'))).toBe('لا شيء ينتظر إجراء. المستندات المنفَّذة في «الكل».');
      await open(KEEPER, '?q=77', [], []);
      expect(words(page.byId('docs-none'))).toContain('لا مستند بهذا البحث أو التصفية.');
      await page.press('عرض الكل');
      expect(query(await answer(WAITING, [...WAITING, DONE]))).toEqual({});
    });
  });

  it('searches by number once the typing stops', async () => {
    await open(KEEPER);
    const box = root().querySelector<HTMLInputElement>('[data-testid="docs-search"]')!;
    await page.type(box, ' 0007 ');
    await new Promise((r) => setTimeout(r, 320));
    expect(query(await answer([READY], [READY]))).toEqual({ search: '0007', waiting: 'true' });
  });

  it('a failed read is tried again', async () => {
    await open(KEEPER);
    await page.press('الكل 4');
    await settle();
    http.match((r) => r.url === ALL).forEach((r) => r.flush(null, { status: 500, statusText: 'x' }));
    await settle();
    await page.press('إعادة المحاولة');
    await answer(WAITING, [...WAITING, DONE]);
    expect(numbers()).toHaveLength(4);
  });

  /** association_docs#324: without the warehouses the documents would come from all of them, so they wait for that read. */
  it('a failed read of the warehouses is said and tried again, and then the documents come by themselves', async () => {
    const MINE = '/api/inventory/warehouses/mine';
    const asked = (): boolean => http.match((r) => r.url.startsWith(ALL)).length > 0;
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'inventory/documents', component: DocumentsListPage }]), ...documentProviders(KEEPER), ScopeStore],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create('/inventory/documents');
    await settle();
    http.expectOne(MINE).flush(null, { status: 500, statusText: 'x' });
    await settle();
    expect(words(page.byId('docs-error'))).toContain('تعذّر تحميل المستندات.');
    expect(asked()).toBe(false);

    await page.press('إعادة المحاولة');
    expect([page.byId('docs-error'), page.byId('docs-none'), asked()]).toEqual([null, null, false]);
    http.expectOne(MINE).flush({ hasAll: false, canOperateAll: false, warehouses: [{ id: MAIN, code: 'M', nameAr: 'المخزن الرئيسي', canOperate: true }] });
    expect(query(await answer(WAITING, [...WAITING, DONE]))).toEqual({ waiting: 'true', warehouseId: MAIN });
    expect(numbers()).toEqual(['SI-2026-0007', 'SI-2026-0008', 'ST-2026-0002']);
  });

  describe('«مستند جديد»', () => {
    it('is typed in one window over the list; once saved the document itself opens there, and the list has it', async () => {
      await open(KEEPER, '?tab=si&new=1&type=StockIssue');
      await answer(WAITING, WAITING);
      expect(url()).toBe('/inventory/documents?tab=si');
      expect(page.byId('draft-window')).not.toBeNull();
      await page.press('استخدام داخلي');
      await page.type(page.field('من مخزن'), MAIN);
      await page.type(page.field('سبب الصرف'), 'مستلزمات المكتب');
      await page.press('حفظ كمسودة');
      http.expectOne({ method: 'POST', url: '/api/inventory/stock-issues' }).flush({ id: DOC_ID, number: READY.number, status: 'Draft' });
      await settle();
      http.expectOne({ method: 'GET', url: `${ALL}/${DOC_ID}` }).flush(detail({}, { allowedActions: ['edit'] }));
      expect((await answer(WAITING, WAITING)).length).toBeGreaterThan(0);
      expect(url()).toBe(`/inventory/documents?tab=si&open=${DOC_ID}`);
      expect(page.byId('draft-window')).toBeNull();
      expect(page.byId('document-window')).not.toBeNull();
    });

    it('a type the reader may not create does not open', async () => {
      await open(KEEPER, '?tab=ob&new=1&type=OpeningBalance');
      expect(page.byId('draft-window')).toBeNull();
    });

    it('a count is typed in the same window', async () => {
      await open(MANAGER, '?tab=sa&new=1&type=StockAdjustment');
      expect(words(page.byId('draft-window'))).toContain('تسوية جديدة');
    });
  });

  it('an old link «type:id» opens the document', async () => {
    await open(KEEPER, '?open=StockTransfer:way');
    http.expectOne(`${ALL}/way`);
  });

  it('the chosen documents go to one file, in the order they were chosen; changing the list drops the choice', async () => {
    await open([...KEEPER, 'Inventory.Reports.Export']);
    const ticks = page.all('tbody [role="checkbox"]') as readonly HTMLElement[];
    for (const n of [2, 0]) ticks[n].click();
    await settle();
    expect(words(root())).toContain('2 محدد');
    await page.press('تصدير');
    await page.press('بي دي إفكل مستند في صفحة جديدة');
    const pdf = http.expectOne({ method: 'POST', url: `${ALL}/export` });
    expect(pdf.request.body).toEqual({ ids: ['way', DOC_ID], format: 'pdf' });
    pdf.flush(new Blob(['x']));
    await settle();
    await page.press('تصدير');
    await page.press('إكسلسطر لكل مستند');
    expect(http.expectOne(`${ALL}/export`).request.body).toEqual({ ids: ['way', DOC_ID], format: 'xlsx' });
    await page.press('الكل 4');
    await answer(WAITING, [...WAITING, DONE]);
    expect(words(root())).not.toContain('محدد');
  });
});
