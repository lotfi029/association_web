import { HttpBackend, HttpErrorResponse, HttpHeaders, type HttpRequest, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { type Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, todayCairo } from '@util/date';
import { reader, screen, words } from '../meals-out/hand-out.fixture';
import { COOK, lineProviders, type LineWorld, newWorld, writes } from './line.fixture';
import { ProductionLinesList } from './production-lines-list';

const LINES = '/api/kitchen/production-lines';
const REQUESTS = '/api/kitchen/material-requests';
/** The fixture's Cook, with the read the seeded role holds beside `Submit`. */
const SEEDED_COOK = [...COOK, 'Kitchen.MaterialRequests.View'];

const TODAY = todayCairo();
const YESTERDAY = addDays(TODAY, -1);
const TOMORROW = addDays(TODAY, 1);

interface Row {
  readonly id: string;
  readonly displayNameAr: string;
  readonly status: string;
  readonly plannedDate: string;
  readonly [more: string]: unknown;
}
const row = (id: string, displayNameAr: string, status: string, plannedDate = TODAY, over: object = {}): Row => ({
  id, number: `KPO_${id}`, mealId: 'm1', mealNameAr: displayNameAr, displayNameAr, nameAr: null, recipeVersionId: 'v1', recipeVersionCode: 'R1', sponsorSupplierId: null, plannedServings: 50,
  producedServings: status === 'Produced' ? 45 : 0, openServings: 0, plannedDate, status, storedStatus: status, isShort: false, runCount: 0, warehouseId: 'w1', ...over,
});

const LINES_NOW: readonly Row[] = [
  row('l5', 'كشري', 'AwaitingMaterials', TOMORROW),
  row('l1', 'غداء الجمعة', 'Ready', TODAY, { nameAr: 'غداء الجمعة', mealNameAr: 'أرز بالدجاج' }),
  row('l2', 'عدس', 'AwaitingMaterials'),
  row('l3', 'مكرونة', 'Draft'),
  row('l4', 'فول', 'Cancelled'),
  row('l6', 'محشي', 'InProduction', YESTERDAY),
  row('l7', 'ملوخية', 'Produced', YESTERDAY),
  row('l8', 'بامية', 'Produced', YESTERDAY),
  row('l9', 'سلطة', 'Produced', YESTERDAY),
];

describe('ProductionLinesList: the ready lists and what each line needs', () => {
  let harness: RouterTestingHarness;
  let w: LineWorld;
  let lines: readonly Row[];
  let requests: { lineId: string; purchaseOrderId: string; purchaseOrderNumber: string | null; purchaseOrderStatus: string }[];
  let leftovers: string[];
  let batches: { lineId: string; remaining: number }[];
  let refused: string[];
  let reads: string[];

  const root = (): HTMLElement => harness.routeNativeElement!;
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  const page = reader(root, settle);
  const url = () => TestBed.inject(Router).url;
  const ready = () => page.all('.ams-list__pick').map(words);
  const names = () => page.all('[data-row-id]').map((r) => words(r.querySelector('strong')));
  const rowOf = (id: string) => root().querySelector<HTMLElement>(`[data-row-id="${id}"]`)!;
  const buttonOf = (id: string) => rowOf(id).querySelector('button');
  /** What the row says it needs, and its button. */
  const needs = (id: string) => [words(rowOf(id).querySelector('.ams-row__now')), buttonOf(id) && words(buttonOf(id))];
  /** The list's own reads (not the facets, a line or the other reads). */
  const listReads = () => reads.filter((r) => r.startsWith(`${LINES}?`));

  /** The lists as the API answers them: its filters, its order, its page. */
  function answer(req: HttpRequest<unknown>): unknown {
    const p = (name: string) => req.params.get(name);
    const found = lines.filter(
      (l) =>
        (!p('from') || l.plannedDate >= p('from')!) &&
        (!p('to') || l.plannedDate <= p('to')!) &&
        (!p('mealId') || l['mealId'] === p('mealId')) &&
        (!p('search') || [l.displayNameAr, l['mealNameAr'], l['number']].some((t) => String(t).includes(p('search')!))),
    );
    switch (req.url) {
      case LINES: {
        const status = p('status')?.split(',');
        const rows = found.filter((l) => !status || status.includes(l.status));
        const [at, size] = [Number(p('page')), Number(p('pageSize'))];
        return new HttpResponse({ body: rows.slice(at * size, (at + 1) * size), headers: new HttpHeaders({ 'X-Total-Count': String(rows.length) }) });
      }
      case `${LINES}/facets`: {
        const status: Record<string, number> = {};
        for (const l of found) status[l.status] = (status[l.status] ?? 0) + 1;
        return { total: found.length, facets: { status } };
      }
      case REQUESTS:
        return p('status') === 'Submitted' ? requests : [];
      case `${LINES}/leftovers`:
        return leftovers.map((lineId) => ({ lineId, items: [{ itemId: 'i1', qty: 1 }] }));
      case '/api/kitchen/meal-batches':
        return p('lineId') ? undefined : p('status') === 'Available' ? batches : [];
      default:
        return undefined;
    }
  }

  /** Here no window can be measured, so a list that fits it shows the fewest rows, five. This address asks for more. */
  const MORE = '/lines?pageSize=20';

  async function open(held: readonly string[] = SEEDED_COOK, at = '/lines'): Promise<void> {
    w = newWorld({ held });
    const base = lineProviders(w);
    const one = (base.find((x) => (x as { provide?: unknown }).provide === HttpBackend) as { useValue: { handle(r: HttpRequest<unknown>): Observable<unknown> } }).useValue;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'lines', component: ProductionLinesList }]),
        ...base,
        {
          provide: HttpBackend,
          useValue: {
            handle: (req: HttpRequest<unknown>) => {
              if (req.method === 'GET') {
                reads.push(req.urlWithParams);
                if (refused.includes(req.url)) return throwError(() => new HttpErrorResponse({ status: 500 }));
                const body = answer(req);
                if (body !== undefined) return of(body instanceof HttpResponse ? body : new HttpResponse({ body }));
              }
              return one.handle(req);
            },
          },
        },
      ],
    });
    harness = await RouterTestingHarness.create(at);
    await settle();
  }

  beforeEach(() => {
    screen();
    [lines, requests, leftovers, batches, refused, reads] = [LINES_NOW, [], [], [], [], []];
  });
  afterEach(() => {
    screen(); // the next file on this worker is not on a phone
    TestBed.resetTestingModule();
  });

  it('opens on today\'s lines, and every ready list shows its count', async () => {
    await open();
    expect(ready()).toEqual(['اليوم 3', 'تنتظر المواد 2', 'جاهزة 1', 'قيد الإنتاج 1', 'مُنتجة 3', 'الكل 9']);
    expect(page.byId('ready-today')!.getAttribute('aria-pressed')).toBe('true');
    // A draft of today is still to be activated; a cancelled line is not work.
    expect(names()).toEqual(['غداء الجمعة', 'عدس', 'مكرونة']);
  });

  it('a ready list holds its status on any day, and «الكل» the drafts and the cancelled lines too', async () => {
    await open(SEEDED_COOK, MORE);
    await page.press('تنتظر المواد 2');
    expect(names()).toEqual(['كشري', 'عدس']);
    await page.press('مُنتجة 3');
    expect(names()).toEqual(['ملوخية', 'بامية', 'سلطة']);
    await page.press('الكل 9');
    expect(names()).toHaveLength(9);
    expect(['l3', 'l4'].map((id) => words(rowOf(id).querySelector('ams-pill')))).toEqual(['مسودة', 'ملغى']);
  });

  it('an address may name the list it opens on, and a list picked is kept in the address', async () => {
    await open(SEEDED_COOK, '/lines?list=waiting');
    expect(page.byId('ready-waiting')!.getAttribute('aria-pressed')).toBe('true');
    expect(names()).toEqual(['كشري', 'عدس']);
    await page.press('جاهزة 1');
    expect([url(), names()]).toEqual(['/lines?list=ready', ['غداء الجمعة']]);
    await page.press('اليوم 3');
    expect(url()).toBe('/lines');
    TestBed.resetTestingModule();
    await open(SEEDED_COOK, '/lines?list=nothing');
    expect(page.byId('ready-today')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('a list picked on a later page opens on its first page, and the address says both', async () => {
    lines = Array.from({ length: 45 }, (_, i) => row(`n${i}`, `بند ${i}`, 'Ready'));
    await open(SEEDED_COOK, `${MORE}&page=2`);
    expect(names()).toHaveLength(20);
    await page.press('جاهزة 45');
    const address = TestBed.inject(Router).parseUrl(url()).queryParams;
    expect([address['list'], address['page']]).toEqual(['ready', undefined]);
    expect(names()[0]).toBe('بند 0');
  });

  it('is read once, with as many rows as the window holds', async () => {
    lines = Array.from({ length: 45 }, (_, i) => row(`n${i}`, `بند ${i}`, 'Ready'));
    await open();
    expect(listReads()).toHaveLength(1);
    expect(listReads()[0]).toContain('pageSize=5');
    expect(names()).toHaveLength(5);
    expect(url()).toBe('/lines');
  });

  it('a row says what its line needs, with the one button for it', async () => {
    requests = [{ lineId: 'l5', purchaseOrderId: 'po1', purchaseOrderNumber: 'PO_1', purchaseOrderStatus: 'InProgress' }];
    leftovers = ['l7'];
    batches = [{ lineId: 'l8', remaining: 12 }];
    await open(SEEDED_COOK, MORE);
    await page.press('الكل 9');
    expect(Object.fromEntries(lines.map((l) => [l.id, needs(l.id)]))).toEqual({
      l5: ['استلام المواد', 'استلام'],
      l1: ['المواد مكتملة', 'بدء الإنتاج'],
      l2: ['شراء المواد الناقصة', 'شراء المواد'],
      l3: ['تفعيل البند', 'تفعيل'],
      l4: ['لا شيء', null],
      l6: ['تسجيل ما أُنتج', 'إنهاء الإنتاج'],
      l7: ['مواد متبقية لم تُرجع', 'إرجاع للمخزن'],
      l8: ['وجبات جاهزة للصرف', 'صرف'],
      l9: ['لا شيء', null],
    });
    // One order bought for two lines is on the way for both.
    requests = ['l5', 'l2'].map((lineId) => ({ ...requests[0], lineId }));
    TestBed.resetTestingModule();
    await open();
    await page.press('تنتظر المواد 2');
    expect(['l5', 'l2'].map(needs)).toEqual([['استلام المواد', 'استلام'], ['استلام المواد', 'استلام']]);
  });

  it('a button shows only to who may make its call', async () => {
    await open(['Kitchen.Production.View', 'Kitchen.MaterialRequests.View', 'Kitchen.Stock.View'], MORE);
    await page.press('الكل 9');
    expect(lines.map((l) => buttonOf(l.id))).toEqual(lines.map(() => null));
    expect(needs('l1')).toEqual(['المواد مكتملة', null]);
    expect(page.byId('lines-new')).toBeNull();
    TestBed.resetTestingModule();
    await open(['Kitchen.Production.View', 'Kitchen.Production.Produce'], MORE);
    await page.press('الكل 9');
    expect(lines.filter((l) => buttonOf(l.id)).map((l) => l.id)).toEqual(['l1', 'l6']);
  });

  it('«صرف» is not there for who may not open the hand-outs', async () => {
    batches = [{ lineId: 'l8', remaining: 12 }];
    await open(SEEDED_COOK.filter((p) => p !== 'Kitchen.MealDistributions.View'), MORE);
    await page.press('الكل 9');
    expect(needs('l8')).toEqual(['وجبات جاهزة للصرف', null]);
  });

  it('asks once for the whole list, never for each line, and only for what a line on screen depends on', async () => {
    await open();
    const others = () => reads.filter((r) => !r.startsWith(`${LINES}?`) && !r.includes('/facets') && /production-lines|material-requests|meal-batches/.test(r)).sort();
    // Today holds a waiting line and no produced one.
    expect(others()).toEqual([`${REQUESTS}?status=PartiallyFulfilled`, `${REQUESTS}?status=Submitted`]);
    reads = [];
    await page.press('مُنتجة 3');
    expect(others()).toEqual(['/api/kitchen/meal-batches?status=Available', '/api/kitchen/meal-batches?status=Expired', `${LINES}/leftovers`]);
  });

  it('who may not read the orders is told the line waits, and gets no button that could be the wrong one', async () => {
    await open(COOK);
    expect(needs('l2')).toEqual(['تنتظر المواد', null]);
    expect(reads.filter((r) => r.startsWith(REQUESTS))).toEqual([]);
  });

  it('a fact that could not be read is said, and asked for again', async () => {
    refused = [REQUESTS];
    await open();
    expect(needs('l2')).toEqual(['تنتظر المواد', null]);
    expect(needs('l1')).toEqual(['المواد مكتملة', 'بدء الإنتاج']);
    expect(words(root())).toContain('تعذّر معرفة ما تحتاجه بعض البنود.');
    refused = [];
    await page.press('إعادة المحاولة');
    expect(needs('l2')).toEqual(['شراء المواد الناقصة', 'شراء المواد']);
    expect(words(root())).not.toContain('تعذّر');
  });

  it('a row\'s button opens the line and runs its step once; the row alone only opens it', async () => {
    await open();
    buttonOf('l1')!.click();
    await settle();
    expect(url()).toBe('/lines?open=l1');
    expect(words(root().querySelector('.ams-drawer h2'))).toBe('غداء الجمعة');
    expect(writes(w).map((c) => `${c.method} ${c.url}`)).toEqual([`POST ${LINES}/l1/start`]);
    page.byId('drawer-close')!.click();
    await settle();
    rowOf('l1').click();
    await settle();
    expect(url()).toBe('/lines?open=l1');
    expect(writes(w)).toHaveLength(1);
  });

  it('a step the server refuses says so in its own words, in the line\'s window', async () => {
    await open();
    w.refuse[`POST ${LINES}/l1/start`] = 'المواد لم تعد كافية.';
    buttonOf('l1')!.click();
    await settle();
    expect(words(root().querySelector('.ams-drawer'))).toContain('المواد لم تعد كافية.');
  });

  it('closing the window reads the rows, the counts and what they need again', async () => {
    await open(SEEDED_COOK, '/lines?open=l1');
    lines = lines.map((l) => (l.id === 'l1' ? { ...l, status: 'InProduction' } : l));
    requests = [{ lineId: 'l2', purchaseOrderId: 'po1', purchaseOrderNumber: null, purchaseOrderStatus: 'Pending' }];
    page.byId('drawer-close')!.click();
    await settle();
    expect(ready().slice(2, 4)).toEqual(['جاهزة 0', 'قيد الإنتاج 2']);
    expect(needs('l1')).toEqual(['تسجيل ما أُنتج', 'إنهاء الإنتاج']);
    expect(needs('l2')).toEqual(['يُنشأ أمر الشراء الآن', null]);
  });

  it('the search takes a name or a number, after a pause, and the counts follow it', async () => {
    await open();
    const search = root().querySelector<HTMLInputElement>('input[type="search"]')!;
    await page.press('الكل 9');
    const before = listReads().length;
    for (const [typed, found] of [[' محشي ', 'محشي'], ['KPO_l7', 'ملوخية'], ['أرز بالدجاج', 'غداء الجمعة']]) {
      await page.type(search, typed);
      await vi.waitFor(() => {
        harness.detectChanges();
        expect(names()).toEqual([found]);
      });
      await settle();
      expect(ready().at(-1)).toBe('الكل 1');
    }
    expect(listReads()).toHaveLength(before + 3);
    await page.type(search, 'لا يوجد');
    await vi.waitFor(() => {
      harness.detectChanges();
      expect(words(root())).toContain('لا توجد بنود بهذا البحث.');
    });
  });

  it('the other filters are under «تصفية»; a date leaves «اليوم», and «اليوم» takes the dates away', async () => {
    await open();
    expect(page.has('المخزن')).toBe(false);
    await page.press('تصفية');
    expect(['المخزن', 'الوجبة', 'من', 'إلى'].filter((l) => !page.has(l))).toEqual([]);
    const [y, m, d] = YESTERDAY.split('-');
    const to = page.field('إلى');
    to.value = `${d}/${m}/${y}`;
    for (const type of ['input', 'change', 'blur']) to.dispatchEvent(new Event(type));
    await settle();
    expect(names()).toEqual(['محشي', 'ملوخية', 'بامية', 'سلطة']);
    expect(ready()).toEqual(['اليوم 3', 'تنتظر المواد 0', 'جاهزة 0', 'قيد الإنتاج 1', 'مُنتجة 3', 'الكل 4']);
    expect(words(page.byId('filters-open'))).toBe('تصفية1');
    await page.press('اليوم 3');
    expect(names()).toEqual(['غداء الجمعة', 'عدس', 'مكرونة']);
    expect(words(page.byId('filters-open'))).toBe('تصفية');
  });

  it('two dates typed the wrong way round are asked for in order, and «مسح التصفية» takes every filter away', async () => {
    await open();
    await page.press('تصفية');
    const typeDate = async (label: string, iso: string) => page.type(page.field(label), iso.split('-').reverse().join('/'));
    await typeDate('من', TODAY);
    await typeDate('إلى', YESTERDAY);
    expect(listReads().at(-1)).toContain(`from=${YESTERDAY}&to=${TODAY}`);
    expect(ready().at(-1)).toBe('الكل 8');
    await page.press('مسح التصفية');
    expect(words(page.byId('filters-open'))).toBe('تصفية');
    expect(ready().at(-1)).toBe('الكل 9');
  });

  it('shows the meal of a named line, its servings and its date, with no id', async () => {
    await open(SEEDED_COOK, MORE);
    await page.press('الكل 9');
    expect(page.all('thead th').map(words)).toEqual(['', 'البند', 'الحصص', 'الموعد', 'الحالة', 'ما يحتاجه الآن', 'الإجراء']);
    expect(words(rowOf('l1').querySelectorAll('td, th')[1])).toContain('أرز بالدجاج');
    expect(words(rowOf('l7'))).toContain('أُنتج 45');
    expect(words(rowOf('l1'))).not.toContain('أُنتج');
  });

  it('says so when the lines could not be read, and tries again', async () => {
    refused = [LINES];
    await open();
    expect(words(page.byId('lines-error'))).toContain('تعذّر تحميل بنود الإنتاج.');
    refused = [];
    await page.press('إعادة المحاولة');
    expect(names()).toHaveLength(3);
  });

  it('a day with no lines says so', async () => {
    lines = [];
    await open();
    expect(words(page.byId('lines-none'))).toBe('لا توجد بنود إنتاج لليوم.');
  });

  it('on a phone each line is a card with its button', async () => {
    screen(true);
    await open();
    expect(page.all('ams-list-frame table')).toEqual([]);
    expect(names()).toEqual(['غداء الجمعة', 'عدس', 'مكرونة']);
    expect(needs('l1')).toEqual(['المواد مكتملة', 'بدء الإنتاج']);
  });
});
