import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentDetail, DocumentLine, DocumentPreview } from '@data/inventory/models/document.model';
import { DOC_ID, DOC_URL, FOOD, MAIN, MANAGER, OIL, RICE, detail, documentProviders, effect, effectRow, line, oil, reader, refusal, screen, words } from '../document.fixture';
import { DraftWindow } from './draft-window';

const COUNTS = '/api/inventory/stock-adjustments';

describe('«تسوية جديدة»: a stock count', () => {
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
  afterEach(() => TestBed.resetTestingModule());

  async function open(): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...documentProviders(MANAGER)] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DraftWindow);
    done = [];
    fixture.componentInstance.done.subscribe((id) => done.push(id));
    fixture.componentRef.setInput('type', 'StockAdjustment');
    fixture.componentRef.setInput('open', true);
    await settle();
    await page.type(page.field('المخزن'), MAIN);
  }
  async function add(name: string): Promise<void> {
    await page.pick('أضف صنفًا', name);
  }
  /** What the warehouse has of each line, in their order, and what the count would do. */
  async function answerEffect(balances: readonly number[], after: Partial<DocumentPreview> = {}): Promise<TestRequest> {
    const asked = await vi.waitFor(async () => {
      await settle();
      return http.expectOne({ method: 'POST', url: `${COUNTS}/preview` });
    }, { timeout: 10_000, interval: 50 });
    asked.flush(effect({ rows: [], lineBalances: balances.map((qty, i) => ({ lineNo: i + 1, qty })), ...after }));
    await settle();
    return asked;
  }
  const row = (name: string): string => words(page.all<HTMLElement>('ams-entry-row').find((r) => r.getAttribute('aria-label') === name));
  const count = (lines: readonly DocumentLine[], over: Partial<DocumentDetail> = {}): DocumentDetail =>
    detail(
      { docType: 'StockAdjustment', number: 'SA-2026-0003', sourceWarehouseId: null, targetWarehouseId: MAIN, issueTo: null, familyId: null, reason: 'جرد دوري' },
      { lines, allowedActions: ['edit', 'submit'], ...over },
    );
  async function answerSaved(saved: DocumentDetail): Promise<TestRequest> {
    const sent = http.expectOne({ method: 'POST', url: COUNTS });
    sent.flush({ id: DOC_ID, number: saved.header.number, status: 'Draft' });
    await settle();
    http.expectOne({ method: 'GET', url: DOC_URL }).flush(saved);
    await settle();
    return sent;
  }

  it('shows the balance, the counted quantity and the difference; «تسوية» saves it and finishes it', async () => {
    await open();
    expect(words(root())).toContain('تسوية جديدة');
    await add('أرز');
    await answerEffect([50]);
    await add('زيت');
    await answerEffect([50, 14]);
    expect(row('أرز')).toContain('الرصيد 50 كجم');
    expect(row('أرز')).toContain('الفرق —');
    await page.type(page.field('المعدود', 1), '12');
    expect(row('زيت')).toContain('الرصيد 14 كجم');
    expect(row('زيت')).toContain('الفرق -2 كجم');
    const asked = await answerEffect([50, 14], { rows: [effectRow({ itemId: OIL, qtyBefore: 14, qtyChange: -2, qtyAfter: 12 })] });
    expect(asked.request.body.lines).toMatchObject([{ itemId: RICE, countedQty: null }, { itemId: OIL, countedQty: 12 }]);
    expect(page.table('doc-effect')[1].slice(0, 5)).toEqual(['زيت', 'المخزن الرئيسي', '14', '-2 كجم', '12']);

    await page.press('تسوية');
    const sent = await answerSaved(count([line({ systemQty: 50 }), oil({ systemQty: 14, countedQty: 12 })]));
    expect(sent.request.body.header).toMatchObject({ targetWarehouseId: MAIN, reason: 'جرد دوري' });
    expect(sent.request.body.lines).toMatchObject([{ itemId: RICE, countedQty: null }, { itemId: OIL, countedQty: 12 }]);
    http.expectOne(`${COUNTS}/${DOC_ID}/submit`).flush({ id: DOC_ID, number: 'SA-2026-0003', status: 'Submitted' });
    await settle();
    expect(done).toEqual([DOC_ID]);
  });

  it('nothing counted yet: that is said, and nothing is saved', async () => {
    await open();
    await add('أرز');
    await answerEffect([50], { canSubmit: false, problems: ['أدخل كمية معدودة واحدة على الأقل.'] });
    await page.press('تسوية');
    expect(page.all('[role="alert"]').map(words)).toEqual(['أدخل كمية معدودة واحدة على الأقل.']);
    http.expectNone({ method: 'POST', url: COUNTS });
  });

  /** 14 are there and 12 were counted, on screen. */
  async function typeCount(): Promise<void> {
    await open();
    await add('زيت');
    await answerEffect([14]);
    await page.type(page.field('المعدود'), '12');
    await answerEffect([14]);
  }

  it('the balance moves while it is saved: it is not finished before the new difference is on screen', async () => {
    await typeCount();
    await page.press('تسوية');
    await answerSaved(count([oil({ systemQty: 13, countedQty: 12 })]));
    http.expectNone(`${COUNTS}/${DOC_ID}/submit`);
    expect(words(page.byId('draft-error'))).toBe('تحرك الرصيد قبل التنفيذ فتغيّر الفرق. راجع الأصناف ثم اضغط «تسوية».');
    await answerEffect([13]);
    expect(row('زيت')).toContain('الفرق -1 كجم');
    await page.press('تسوية');
    http.expectOne(`${COUNTS}/${DOC_ID}/submit`);
  });

  it('the balance could not be read: the count is saved and finished by the first press', async () => {
    await open();
    await add('زيت');
    await page.type(page.field('المعدود'), '12');
    const asked = await vi.waitFor(async () => {
      await settle();
      return http.expectOne({ method: 'POST', url: `${COUNTS}/preview` });
    }, { timeout: 10_000, interval: 50 });
    asked.flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(row('زيت')).toContain('الفرق —');
    await page.press('تسوية');
    await answerSaved(count([oil({ systemQty: 14, countedQty: 12 })]));
    expect(page.byId('draft-error')).toBeNull();
    http.expectOne(`${COUNTS}/${DOC_ID}/submit`).flush({ id: DOC_ID, number: 'SA-2026-0003', status: 'Submitted' });
    await settle();
    expect(done).toEqual([DOC_ID]);
  });

  it('the server refuses it because the balance moved: the new balance is read, and the next press counts from it', async () => {
    await typeCount();
    await page.press('تسوية');
    await answerSaved(count([oil({ systemQty: 14, countedQty: 12 })]));
    const why = refusal('Adjustment.StockChanged', 'تحرك الرصيد بعد حفظ التسوية؛ افتحها وراجع الفرق ثم نفِّذها.');
    http.expectOne(`${COUNTS}/${DOC_ID}/submit`).flush(why.body, why.options);
    await settle();
    expect(words(page.byId('draft-error'))).toBe('تحرك الرصيد بعد حفظ التسوية؛ افتحها وراجع الفرق ثم نفِّذها.');
    await answerEffect([13]);
    expect(row('زيت')).toContain('الرصيد 13 كجم');
    await page.press('تسوية');
    http.expectOne({ method: 'PUT', url: `${COUNTS}/${DOC_ID}` });
  });

  it('a load that the server refuses says why, and does not ask for an item', async () => {
    await open();
    await page.press('تحميل الأصناف');
    await answerSaved(count([]));
    const why = refusal('Adjustment.TooManyItems', 'سيُحمَّل أكثر من 2000 صنف؛ اختر مجموعة أصناف.');
    http.expectOne(`${COUNTS}/${DOC_ID}/load-lines`).flush(why.body, why.options);
    await settle();
    expect(page.all('[role="alert"]').map(words)).toEqual(['سيُحمَّل أكثر من 2000 صنف؛ اختر مجموعة أصناف.']);
  });

  it('its rows are loaded by group, each with its balance; what was counted before stays', async () => {
    await open();
    await add('زيت');
    await answerEffect([14]);
    await page.type(page.field('المعدود'), '12');
    await answerEffect([14]);

    await page.type(page.field('أصناف قسم'), FOOD);
    await page.press('تحميل الأصناف');
    // The rows are loaded into a saved draft.
    await answerSaved(count([oil({ systemQty: 14, countedQty: 12 })]));
    const load = http.expectOne({ method: 'POST', url: `${COUNTS}/${DOC_ID}/load-lines` });
    expect(load.request.headers.get('If-Match')).toBe('"11"');
    expect(load.request.body).toEqual({ groupId: FOOD, itemIds: null });
    load.flush({ lines: 2 });
    await settle();
    http.expectOne({ method: 'GET', url: DOC_URL }).flush(count([line({ systemQty: 50, uomId: 'kg' }), oil({ systemQty: 14 })], { version: '12' }));
    await settle();
    expect(page.all('ams-entry-row').map((r) => r.getAttribute('aria-label'))).toEqual(['أرز', 'زيت']);
    http.expectNone((r) => r.url.endsWith('/uoms')); // counted in the stock unit: nothing is asked for each row
    expect(page.field('المعدود', 0).value).toBe('');
    expect(page.field('المعدود', 1).value).toBe('12');
    await answerEffect([50, 14]);
    expect(row('أرز')).toContain('الرصيد 50 كجم');
    expect(row('زيت')).toContain('الفرق -2 كجم');
    expect(done).toEqual([]);

    await page.press('تسوية');
    http.expectOne({ method: 'PUT', url: `${COUNTS}/${DOC_ID}` }).flush(null, { headers: { ETag: '"13"' } });
    await settle();
    expect(http.expectOne({ method: 'PUT', url: `${COUNTS}/${DOC_ID}/lines` }).request.body.lines).toMatchObject([{ itemId: RICE, countedQty: null }, { itemId: OIL, countedQty: 12 }]);
  });
});
