import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECORD_WINDOW, RecordRef } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import type { KitchenReportsOverview } from '@data/kitchen/models/kv2.model';
import { addDays, plainText, todayCairo } from '@util/date';
import { KitchenReportsPage } from './kitchen-reports-page';
import { overviewRange } from './overview-report';

const DASHBOARD = 'Kitchen.Dashboard.View';
const PRODUCTION = 'Kitchen.Production.View';
const REPORTS = 'Kitchen.Reports.View';
const EXPORT = 'Kitchen.Reports.Export';
const COSTING = 'Kitchen.Costing.View';
/** Who may open every record the report names. */
const RECORDS = [PRODUCTION, 'Kitchen.Stock.View', 'Kitchen.Meals.View', 'Kitchen.Purchases.Receive', 'Inventory.Products.View', 'Inventory.Suppliers.View'];
const OVERVIEW = '/api/kitchen/reports/overview';

/** A sum as the app writes it. */
const egp = (amount: string) => `${amount} ج.م.`;
const kpi = (value: number, changePercent: number | null = null) => ({ value, previous: null, changePercent });
const today = todayCairo();

/** One period as the API answers it to a holder of `Kitchen.Costing.View`; every figure is its own, so none can stand in for another. */
function overview(over: Partial<KitchenReportsOverview> = {}): KitchenReportsOverview {
  return {
    from: '2026-12-01',
    to: '2026-12-07',
    groupBy: 'day',
    previousFrom: '2026-11-24',
    previousTo: '2026-11-30',
    home: {
      from: '2026-12-01',
      to: '2026-12-07',
      groupBy: 'day',
      kpis: { plannedToday: kpi(0), producedToday: kpi(0), distributedToday: kpi(0), plannedInPeriod: kpi(500), producedInPeriod: kpi(410, 12), distributedInPeriod: kpi(390, -4), costPerServing: kpi(31.5, 5) },
      linesByStatus: [{ status: 'AwaitingMaterials', count: 3 }, { status: 'Produced', count: 6 }, { status: 'Cancelled', count: 9 }],
      series: [],
      mealCostTarget: 30,
      lineCosts: {
        lines: [{ lineId: 'l1', number: 'PL-1', displayNameAr: 'غداء السبت', plannedDate: '2026-12-02', status: 'PartiallyProduced', servings: 100, materials: 2001, other: 301, total: 2302, perServing: 23.02, estimated: true, partial: true }],
        lineCount: 1, total: 2302, servings: 100, perServing: 23.02,
      },
      readyMeals: { servingsOnHand: 77, batchesExpiring: 1, servingsExpiring: 12, expiredServings: 5, openDistributions: 2, warnings: [] },
      distributedByRecipient: [{ mode: 'Family', labelAr: 'أسر', servings: 300 }, { mode: 'General', labelAr: 'توزيع عام', servings: 90 }],
      insights: [],
    },
    notes: [{ kind: 'ExpiredMeals', severity: 'Urgent', textAr: '5 حصص منتهية لم تُسجّل هدرًا.', section: 'meals' }],
    periods: [{ from: '2026-12-01', to: '2026-12-01', partial: false, planned: 60, produced: 55, distributed: 50, costPerServing: 29.75 }],
    production: {
      planned: 500, produced: 410, planPercent: 82, distributed: 390, distributedPercent: 95.1, lateCount: 21,
      late: [{ lineId: 'l2', number: 'PL-2', displayNameAr: 'عشاء الأحد', plannedDate: '2026-11-20', status: 'Ready', plannedServings: 80, producedServings: 0, daysLate: 17 }],
    },
    cost: {
      perMeal: 31.5, previousPerMeal: 30.1, changePercent: 5, target: 30, total: 9876.5,
      parts: [{ part: 'Recipe', labelAr: 'مواد الوصفة', value: 9000, percent: 91 }, { part: 'Labour', labelAr: 'عمالة', value: 611, percent: 6 }, { part: 'Gas', labelAr: 'غاز', value: 122, percent: 1 }, { part: 'Other', labelAr: 'أخرى', value: 143.5, percent: 2 }],
      overEstimate: [{ lineId: 'l3', number: 'PL-3', displayNameAr: 'فطور الاثنين', estimated: 20, actual: 26, overPercent: 30, partial: false }],
    },
    materials: {
      topConsumed: [{ itemId: 'i1', nameAr: 'أرز', unitNameAr: 'كجم', qty: 40, value: 1600, lines: 4 }],
      consumedValue: 8100, wastedQty: 6, wastedValue: 111, writeOffs: 2, writeOffValue: 222, returns: 1, returnValue: 333,
      leftoverLines: 1, leftovers: [{ lineId: 'l4', number: 'PL-4', itemId: 'i2', nameAr: 'زيت', unitNameAr: 'لتر', qty: 3 }], storeValueNow: 44444,
    },
    purchases: {
      open: 1, drafts: 1, receivedValue: 5555, receivedOrders: 3,
      orders: [{ id: 'po1', number: 'PO-1', status: 'Draft', statusAr: 'مسودة', daysOpen: 4, lineNumber: 'PL-5', remainingValue: 666, lineId: 'l5' }],
    },
    meals: {
      delivered: 8, openDistributions: 2, wasted: 15, movedToWarehouse: 7, onHand: 77, expiring: 12, expiredNotWrittenOff: 5, wastedValue: 777,
      batches: [{ batchId: 'b1', number: 'MB-1', mealNameAr: 'كشري', remaining: 12, useByUtc: '2026-12-07T12:00:00Z', expired: false, mealId: 'm1' }],
    },
    sponsors: [{ supplierId: 's1', supplierNameAr: 'مؤسسة الخير', lines: 2, produced: 180, cost: 8888 }],
    ...over,
  };
}

/** What an API that does not know the field yet sends. */
const without = (of: object, field: string) => Object.fromEntries(Object.entries(of).filter(([key]) => key !== field));

/** The same period without `Kitchen.Costing.View`. */
function withoutMoney(): KitchenReportsOverview {
  const o = overview();
  return {
    ...o,
    cost: null,
    home: { ...o.home, mealCostTarget: null, lineCosts: null, kpis: { ...o.home.kpis, costPerServing: null } },
    periods: o.periods.map((p) => ({ ...p, costPerServing: null })),
    materials: { ...o.materials, topConsumed: o.materials.topConsumed.map((i) => ({ ...i, value: null })), consumedValue: null, wastedValue: null, writeOffValue: null, returnValue: null, storeValueNow: null },
    purchases: { ...o.purchases, receivedValue: null, orders: o.purchases.orders.map((p) => ({ ...p, remainingValue: null })) },
    meals: { ...o.meals, wastedValue: null },
    sponsors: o.sponsors!.map((s) => ({ ...s, cost: null })),
  };
}

/** «ملخص المطبخ» through its page, the real router and the HTTP client; only the wire is faked. */
describe('the kitchen summary report', () => {
  let answer: (req: HttpRequest<unknown>) => Observable<HttpResponse<unknown>>;
  let calls: HttpRequest<unknown>[];
  let opened: RecordRef[];
  let changed: (() => void)[];
  let print: ReturnType<typeof vi.spyOn>;
  let saved: { readonly name: string; readonly blob: Blob }[];
  const urls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };

  beforeEach(() => {
    answer = () => of(new HttpResponse({ body: overview() }));
    calls = [];
    opened = [];
    changed = [];
    saved = [];
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    let last: Blob;
    URL.createObjectURL = (blob) => ((last = blob as Blob), 'blob:x');
    URL.revokeObjectURL = () => undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ name: this.download, blob: last });
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    URL.createObjectURL = urls.create;
    URL.revokeObjectURL = urls.revoke;
  });

  const open = async (held: readonly string[], query = 'r=overview') => {
    const has = (p: string) => held.includes(p);
    const handle = (req: HttpRequest<unknown>) => {
      calls.push(req);
      if (req.url === '/api/kitchen/reports/expiry') return of(new HttpResponse({ body: { withinHours: 24, batches: [], losses: [] } }));
      return req.url === OVERVIEW || req.url === '/api/exports/xlsx' ? answer(req) : of(new HttpResponse({ body: [] }));
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'reports', component: KitchenReportsPage }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: RECORD_WINDOW, useValue: { open: (ref: RecordRef, done: () => void) => (opened.push(ref), changed.push(done)) } },
        { provide: PermissionService, useValue: { has, hasAny: (ps: readonly string[]) => ps.some(has), employeeId: () => null } },
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/reports?m=kitchen&${query}`, KitchenReportsPage);
    const el = harness.routeNativeElement!;
    const settle = async () => {
      await new Promise((r) => setTimeout(r, 5));
      harness.detectChanges();
    };
    await settle();
    await settle();
    const section = (key: string) => el.querySelector<HTMLElement>(`[data-report-section="${key}"]`)!;
    /** The figures of a section: label → value. */
    const figures = (key: string) =>
      Object.fromEntries([...section(key).querySelectorAll('.ams-metric')].map((m) => [text(m.querySelector('.ams-metric__label')), text(m.querySelector('.ams-metric__value'))]));
    const button = (label: string) => [...el.querySelectorAll('button')].find((b) => text(b) === label);
    const press = async (label: string) => {
      button(label)!.click();
      await settle();
    };
    return { el, settle, section, figures, button, press };
  };
  const text = (e: Element | null | undefined) => plainText(e?.textContent).replace(/\s+/g, ' ').trim();
  const reads = () => calls.filter((c) => c.url === OVERVIEW);
  const asked = () => reads().map((c) => Object.fromEntries(c.params.keys().map((k) => [k, c.params.get(k)])));
  const address = () => TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams;

  it('opens on the last seven days, day by day, and shows the eight insights in the owner\'s order', async () => {
    const { el, section } = await open([DASHBOARD]);
    expect(asked()).toEqual([{ from: addDays(today, -6), to: today, groupBy: 'day' }]);
    expect(text(el.querySelector('h2'))).toBe('ملخص المطبخ');
    expect([...el.querySelectorAll('[data-report-section]')].map((s) => text(s.querySelector('h3')))).toEqual([
      'ملاحظات الفترة', 'المنتج من المخطط', 'تكلفة الوجبة', 'من استلم الوجبات', 'الهدر', 'ما صُرف من مال', 'ما لدينا الآن', 'المتأخر والمتوقف', 'لكل كفيل',
    ]);
    expect(text(section('notes'))).toContain('عاجل');
    expect(el.querySelector('canvas, svg[role="img"]')).toBeNull();
  });

  it.each([[[DASHBOARD]], [[PRODUCTION]], [[REPORTS, DASHBOARD]], [[REPORTS, PRODUCTION]]])('a holder of %j reads it, and nothing it may not', async (held) => {
    const { el } = await open(held);
    expect(el.querySelector('[data-report-view="overview"]')).not.toBeNull();
    // The funds and warehouses belong to the other reports' filters.
    expect([...new Set(calls.map((c) => c.url))]).toEqual([OVERVIEW]);
  });

  it.each([
    [[REPORTS], 'overview'],
    [[DASHBOARD], 'production-cost'],
    [[PRODUCTION], 'store-stock'],
  ])('a holder of %j is told %s is not theirs, and nothing is asked for', async (held, report) => {
    const { el } = await open(held, `r=${report}`);
    expect(text(el)).toContain('هذا التقرير لمن يملك صلاحية عرضه.');
    expect(el.querySelector('[data-testid="report-filters"]')).toBeNull();
    expect(el.querySelector('[data-testid="report-csv"]')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('each figure stands under its own name', async () => {
    const { figures, section } = await open([DASHBOARD, COSTING]);
    expect(figures('produced')).toEqual({ 'أُنتج (حصص)': '410', 'المخطط (حصص)': '500', 'نسبة التنفيذ': '82%', 'صُرف (حصص)': '390' });
    expect(figures('cost')).toMatchObject({ 'تكلفة الوجبة': egp('31.50'), 'الهدف': egp('30.00'), 'تكلفة بنود الفترة': egp('9,876.50'), 'قيمة المواد المستهلكة': egp('8,100.00') });
    expect(figures('received')).toEqual({ 'وجبات صُرفت (حصص)': '390', 'أذون صرف سُلّمت': '8', 'نُقلت إلى مخزن (حصص)': '7' });
    // The meals' waste and the materials' waste are two values.
    expect(figures('waste')).toEqual({ 'هدر الوجبات (حصص)': '15', 'قيمة هدر الوجبات': egp('777.00'), 'هدر المواد (كمية)': '6', 'قيمة هدر المواد': egp('111.00'), 'أذون شطب المواد': '2' });
    expect(figures('spent')).toEqual({ 'مشتريات استُلمت': egp('5,555.00'), عمالة: egp('611.00'), غاز: egp('122.00'), أخرى: egp('143.50') });
    expect(figures('held')).toMatchObject({ 'وجبات جاهزة (حصص)': '77', 'قيمة المخزن الآن': egp('44,444.00') });
    expect(figures('stuck')).toEqual({ 'بنود متأخرة عن موعدها': '21', 'بنود تنتظر المواد': '3', 'أوامر شراء مفتوحة': '1', 'أذون صرف لم تُسلَّم': '2' });
    expect(text(section('stuck'))).toContain('يُعرض أول 1 من 21 من البنود المتأخرة.');
    expect(text(section('sponsors').querySelector('tbody'))).toMatch(/مؤسسة الخير.*2.*180.*8,888\.00/);
  });

  it('the store\'s value says it is now and not the period\'s, and no sponsor is a share of what was produced', async () => {
    const { section } = await open([DASHBOARD, COSTING]);
    expect(text(section('held'))).toContain('لحظة فتح التقرير، وليست قيمة الفترة');
    expect(text(section('sponsors'))).toContain('المخططة في الفترة');
    expect(text(section('sponsors').querySelector('table'))).not.toContain('%');
  });

  it('every name opens its record for who may open it', async () => {
    const { el } = await open([...RECORDS, COSTING]);
    for (const b of el.querySelectorAll<HTMLElement>('tbody .ams-name .ams-opener')) b.click();
    expect(opened).toEqual([
      { kind: 'kitchenLine', id: 'l3' },
      { kind: 'kitchenLine', id: 'l1' },
      { kind: 'item', id: 'i1' },
      { kind: 'meal', id: 'm1' },
      { kind: 'mealBatch', id: 'b1' },
      { kind: 'item', id: 'i2' },
      { kind: 'kitchenLine', id: 'l4' },
      { kind: 'kitchenLine', id: 'l2' },
      { kind: 'kitchenPurchaseOrder', id: 'po1' },
      { kind: 'kitchenLine', id: 'l5' },
      { kind: 'supplier', id: 's1' },
    ]);
  });

  it('and is plain text for who may not', async () => {
    const { el } = await open([DASHBOARD, COSTING]);
    expect(el.querySelectorAll('tbody .ams-name .ams-opener').length).toBe(0);
    for (const name of ['غداء السبت', 'أرز', 'كشري', 'MB-1', 'PO-1', 'PL-5', 'مؤسسة الخير']) expect(text(el), name).toContain(name);
  });

  it('what is done in a record\'s window is read again', async () => {
    const { el, settle } = await open([...RECORDS]);
    el.querySelector<HTMLElement>('tbody .ams-name .ams-opener')!.click();
    changed[0]();
    await settle();
    expect(reads().length).toBe(2);
  });

  it('without the cost permission every sum is «—», the tables that are only cost are gone, and nothing reads 0.00', async () => {
    answer = () => of(new HttpResponse({ body: withoutMoney() }));
    const { el, figures, section } = await open([DASHBOARD]);
    expect(new Set(Object.values(figures('cost')).slice(0, 5))).toEqual(new Set(['—']));
    expect(figures('waste')).toMatchObject({ 'قيمة هدر الوجبات': '—', 'قيمة هدر المواد': '—' });
    expect(figures('spent')).toEqual({ 'مشتريات استُلمت': '—', 'تكاليف أخرى': '—' });
    expect(figures('held')['قيمة المخزن الآن']).toBe('—');
    expect([...section('cost').querySelectorAll('.ams-table-group__title')].map(text)).toEqual(['أكثر المواد استهلاكًا']);
    expect(text(el)).not.toMatch(/\d\.\d\d(?!\d)/);
  });

  it('an API from before the new fields reads as «—» and empty lists', async () => {
    const o = overview();
    const old = {
      ...without(o, 'sponsors'),
      materials: without(o.materials, 'storeValueNow'),
      purchases: { ...o.purchases, orders: o.purchases.orders.map((order) => without(order, 'lineId')) },
      meals: { ...without(o.meals, 'wastedValue'), batches: o.meals.batches.map((batch) => without(batch, 'mealId')) },
    };
    answer = () => of(new HttpResponse({ body: old }));
    const { el, figures, section } = await open([...RECORDS, COSTING]);
    expect([figures('waste')['قيمة هدر الوجبات'], figures('held')['قيمة المخزن الآن']]).toEqual(['—', '—']);
    expect(text(section('sponsors'))).toContain('لا بيانات كفلاء في هذه الفترة.');
    const names = [...el.querySelectorAll('tbody .ams-name .ams-opener')].map(text);
    expect(names).toContain('PO-1');
    expect(names).not.toContain('PL-5');
    expect(names).not.toContain('كشري');
  });

  describe('the link from the expiring batches to «صلاحية الوجبات»', () => {
    const TABLE = 'دفعات وجبات انتهت أو تقترب من الانتهاء';
    const links = (el: HTMLElement) => [...el.querySelectorAll<HTMLAnchorElement>('[data-report-view] .ams-table-group__link a')];

    it('opens that report, where the reader chooses the hours', async () => {
      const { el, section, settle } = await open([DASHBOARD, REPORTS]);
      expect(links(el).map(text)).toEqual(['اختر عدد الساعات في تقرير «صلاحية الوجبات»']);
      const [link] = links(el);
      expect(section('held').contains(link)).toBe(true);
      expect(text(link.closest('.ams-table-group__item')!.querySelector('.ams-table-group__title'))).toBe(TABLE);
      // click() is replaced above, for the downloads.
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await settle();
      await settle();
      expect(address()).toEqual({ m: 'kitchen', r: 'expiry' });
      expect(text(el.querySelector('h2'))).toBe('صلاحية الوجبات');
      expect(el.querySelector('[data-filter="withinHours"]')).not.toBeNull();
    });

    it('is there with no batch in the table too', async () => {
      answer = () => of(new HttpResponse({ body: overview({ meals: { ...overview().meals, batches: [] } }) }));
      expect(links((await open([DASHBOARD, REPORTS])).el).length).toBe(1);
    });

    it.each([[[DASHBOARD]], [[PRODUCTION]]])('a holder of %j may not open that report, and sees no link', async (held) => {
      const { el } = await open(held);
      expect(text(el)).toContain(TABLE);
      expect(links(el)).toEqual([]);
    });

    it('is not printed and not exported', async () => {
      const { el, press, settle } = await open([DASHBOARD, REPORTS, EXPORT]);
      expect(links(el)[0].closest('.no-print')).not.toBeNull();
      await press('تصدير Excel');
      await settle();
      const sent = calls.find((c) => c.url === '/api/exports/xlsx')!.body as { csv: string };
      expect(sent.csv).toContain(TABLE);
      expect(sent.csv).not.toContain('صلاحية الوجبات');
    });
  });

  it('a ready period is one request, by its own unit, and stays in the address', async () => {
    const { el, settle, press } = await open([DASHBOARD]);
    const on = () => text(el.querySelector('[data-testid="report-preset"] [aria-checked="true"]'));
    expect(on()).toBe('آخر 7 أيام');
    await press('آخر 30 يومًا');
    await settle();
    expect(asked().slice(1)).toEqual([{ from: addDays(today, -29), to: today, groupBy: 'week' }]);
    expect(address()).toMatchObject({ r: 'overview', 'f.from': addDays(today, -29), 'f.to': today, 'f.groupBy': 'week' });
    expect(on()).toBe('آخر 30 يومًا');
    expect(overviewRange('thisMonth', '2026-12-25')).toEqual({ from: '2026-12-01', to: '2026-12-25' });
  });

  it('a period typed by hand is no ready one; the days the API answered for are the ones shown, printed and exported', async () => {
    const { el, press, settle } = await open([DASHBOARD, EXPORT], 'r=overview&f.from=2026-12-01&f.to=2027-01-01');
    expect(asked()[0]).toMatchObject({ from: '2026-12-01', to: '2027-01-01' });
    expect(el.querySelector('[data-testid="report-preset"] [aria-checked="true"]')).toBeNull();
    expect(text(el.querySelector('[data-testid="report-basis"]'))).toBe('أرقام الفترة: 01/12/2026 – 07/12/2026');
    await press('تصدير Excel');
    await settle();
    const body = calls.find((c) => c.url === '/api/exports/xlsx')!.body as { meta: { key: string; value: string }[] };
    expect(body.meta.map((m) => [m.key, plainText(m.value)])).toEqual([['من تاريخ', '01/12/2026'], ['إلى تاريخ', '07/12/2026'], ['التجميع', 'كل يوم']]);
  });

  it.each([
    ['f.from=2026-12-07&f.to=2026-12-01', 'نهاية الفترة قبل بدايتها.'],
    ['f.from=2020-01-01&f.to=2026-12-01', 'أقصى فترة ثلاث سنوات.'],
    ['f.from=&f.to=2026-12-01', 'اختر من تاريخ لعرض التقرير.'],
  ])('%s is refused here, in words', async (query, words) => {
    const { el } = await open([DASHBOARD], `r=overview&${query}`);
    expect(text(el)).toContain(words);
    expect(calls).toEqual([]);
  });

  it('a failed read shows the server\'s words', async () => {
    answer = () => throwError(() => new HttpErrorResponse({ status: 400, error: { title: 'x', status: 400, detail: 'الفترة غير صحيحة.' } }));
    const { el } = await open([DASHBOARD]);
    expect(text(el)).toContain('الفترة غير صحيحة.');
  });

  it('prints the report on screen, with no other read', async () => {
    const { el, press, settle } = await open([DASHBOARD]);
    await press('طباعة');
    await settle();
    expect(print).toHaveBeenCalledTimes(1);
    expect(el.querySelectorAll('ams-print-page [data-report-section]').length).toBe(9);
    expect(reads().length).toBe(1);
  });

  describe('export', () => {
    const csvOf = async (held: readonly string[]) => {
      const page = await open(held);
      await page.press('تصدير CSV');
      expect(saved.map((s) => s.name)).toEqual(['overview.csv']);
      return (await saved[0].blob.text()).replace(/^\ufeff/, '').split('\r\n');
    };

    it('the sheet holds every section, a figure a row, with the title and the period above it', async () => {
      const { press, settle } = await open([DASHBOARD, COSTING, EXPORT]);
      await press('تصدير Excel');
      await settle();
      const sent = calls.find((c) => c.url === '/api/exports/xlsx')!.body as { title: string; fileName: string; csv: string };
      expect([sent.title, sent.fileName]).toEqual(['ملخص المطبخ', 'overview']);
      const rows = sent.csv.replace(/^\ufeff/, '').split('\r\n');
      expect(rows[0]).toBe('القسم,الجدول,السجل,الرقم,البيان,القيمة');
      expect(rows.every((r) => (r.match(/("[^"]*"|[^,]*)(,|$)/g) ?? []).length >= 6)).toBe(true);
      expect(rows).toContain(`الهدر,,,,قيمة هدر الوجبات,${egp('777.00')}`);
      expect(rows).toContain(`لكل كفيل,,مؤسسة الخير,,تكلفة بنوده,"${egp('8,888.00')}"`);
      expect(rows).toContain('المتأخر والمتوقف,بنود متأخرة,عشاء الأحد,PL-2,التأخير (يوم),17');
      expect(rows).toContain('ما لدينا الآن,,,,قيمة المخزن الآن: تفصيل,لحظة فتح التقرير، وليست قيمة الفترة');
    });

    it('holds no sum its reader may not see', async () => {
      answer = () => of(new HttpResponse({ body: withoutMoney() }));
      const rows = await csvOf([DASHBOARD, EXPORT]);
      expect(rows).toContain('الهدر,,,,قيمة هدر الوجبات,—');
      expect(rows.join('\n')).not.toMatch(/\d\.\d\d(?!\d)/);
    });

    it('is offered only with its permission', async () => {
      const { button } = await open([DASHBOARD, REPORTS]);
      expect(button('تصدير Excel')).toBeUndefined();
      expect(button('طباعة')!.disabled).toBe(false);
    });

    it('that fails says why with the server\'s words', async () => {
      answer = (req) =>
        req.url === OVERVIEW
          ? of(new HttpResponse({ body: overview() }))
          : throwError(() => new HttpErrorResponse({ status: 400, error: new Blob([JSON.stringify({ title: 'x', status: 400, detail: 'الملف كبير.' })], { type: 'application/problem+json' }) }));
      const { el, press, settle } = await open([DASHBOARD, EXPORT]);
      await press('تصدير Excel');
      await settle();
      await settle();
      expect(text(el.querySelector('.inline-error'))).toBe('الملف كبير.');
    });
  });
});