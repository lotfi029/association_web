import { HttpBackend, HttpErrorResponse, type HttpRequest, HttpResponse } from '@angular/common/http';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { addDays, plainText, todayCairo } from '@util/date';
import { lineProviders, type LineWorld, newWorld, writes } from '../lines/line.fixture';
import { reader, screen, words as spaced } from '../meals-out/hand-out.fixture';
import { KitchenHomePage } from './kitchen-home-page';

const DASHBOARD = 'Kitchen.Dashboard.View';
const PRODUCTION = 'Kitchen.Production.View';
const SUBMIT = 'Kitchen.MaterialRequests.Submit';
const MANAGE = 'Kitchen.Purchases.Manage';
/** The seeded roles (`KitchenRoleSeeder.cs`), as far as this page asks. */
const COOK = [
  DASHBOARD, PRODUCTION, 'Kitchen.Production.Create', 'Kitchen.Production.Produce', SUBMIT, 'Kitchen.MaterialRequests.View', 'Kitchen.Purchases.Receive', 'Kitchen.Store.View',
  'Kitchen.Stock.View', 'Kitchen.Meals.View', 'Kitchen.MealDistributions.View', 'Kitchen.MealDistributions.Create', 'Kitchen.MealDistributions.Confirm', 'Kitchen.MealWaste.View',
  'Kitchen.MealWaste.Create',
];
const MANAGER = [...COOK, MANAGE];

const HOME = '/api/kitchen/home';
const DECISIONS = '/api/kitchen/decisions';
const FACETS = '/api/kitchen/production-lines/facets';
const ORDERS = '/api/inventory/purchase-orders';
const STORED = 'ams.kitchen.home.postponed.e1';

const TODAY = todayCairo();
const words = (e: Element | null | undefined) => plainText(spaced(e));

interface Sent {
  readonly kind: string;
  readonly key: string;
  readonly [more: string]: unknown;
}
/** One decision of each kind, as `GetKitchenDecisions` writes it. */
const MEALS: Sent = { kind: 'MealsExpiring', severity: 'Danger', titleAr: 'وجبات تنتهي قريبًا', detailAr: '20 حصة عدس من KMB_1 خلال 5 ساعات', key: 'MealsExpiring:b1:20', entityId: 'b1', entityNumber: 'KMB_1', actions: ['distribute', 'waste'] };
const MISSING: Sent = { kind: 'LineMissingMaterials', severity: 'Warning', titleAr: 'بند ينقصه مواد', detailAr: 'غداء السبت', key: 'LineMissingMaterials:l1:20261226', entityId: 'l1', entityNumber: 'KPO_1', actions: ['buy', 'openLine'] };
const DRAFT: Sent = { kind: 'PoAwaitingSend', severity: 'Info', titleAr: 'أمر شراء بانتظار التأكيد', detailAr: 'PO_1 منذ يوم', key: 'PoAwaitingSend:p1:Draft', entityId: 'p1', entityNumber: 'PO_1', actions: ['openPurchaseOrder'] };
const DRAFT_BY_HAND: Sent = { ...DRAFT, detailAr: 'PO_2 منذ يوم', key: 'PoAwaitingSend:p2:Draft', entityId: 'p2', entityNumber: 'PO_2' };
const RECEIVE: Sent = { kind: 'PoReadyToReceive', severity: 'Info', titleAr: 'أمر شراء جاهز للاستلام', detailAr: 'PO_3', key: 'PoReadyToReceive:p3:InProgress', entityId: 'p3', entityNumber: 'PO_3', actions: ['receive', 'openPurchaseOrder'] };
const FINISH: Sent = { kind: 'LineToFinish', severity: 'Info', titleAr: 'هل انتهى الطبخ؟', detailAr: 'غداء الجمعة', key: 'LineToFinish:l1', entityId: 'l1', entityNumber: 'KPO_1', actions: ['finish', 'openLine'] };
const LEFT: Sent = { kind: 'LineLeftovers', severity: 'Info', titleAr: 'مواد متبقية', detailAr: 'غداء الخميس', key: 'LineLeftovers:l1:2', entityId: 'l1', entityNumber: 'KPO_1', actions: ['returnLeftover', 'openLine'] };
const NEW_KIND: Sent = { kind: 'SomethingNew', severity: 'Info', titleAr: 'شيء جديد', detailAr: 'لم يُعرف بعد', key: 'SomethingNew:x', entityId: 'x', entityNumber: null, actions: ['dance'] };

const order = (id: string, source: string, over: object = {}) => ({ id, number: `PO_${id}`, status: 'Draft', lineCount: 1, source, toKitchen: true, ...over });
const kpi = (value: number) => ({ value, previous: null, changePercent: null });
/** What ended today (`producedToday`) is always another number: a line of another day ended too. */
const home = (producedOfPlannedToday: number, plannedToday: number, servingsOnHand: number, batchesExpiring: number) => ({
  kpis: { producedToday: kpi(producedOfPlannedToday + 35), producedOfPlannedToday: kpi(producedOfPlannedToday), plannedToday: kpi(plannedToday) },
  readyMeals: { servingsOnHand, batchesExpiring },
});

@Component({ template: '' })
class Elsewhere {}

describe('KitchenHomePage', () => {
  let harness: RouterTestingHarness;
  let w: LineWorld;
  /** What each read answers now; a missing one fails. */
  let answers: Record<string, unknown>;
  let reads: string[];
  /** While set, starting an order waits for it. */
  let hold: Subject<unknown> | null;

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
  const decisions = (...items: Sent[]) => ({ total: items.length, items });
  const rows = () => page.all<HTMLElement>('[data-attention-id]');
  const row = (d: Sent) => rows().find((r) => r.getAttribute('data-attention-id') === d.key)!;
  const buttons = (d: Sent) => [...row(d).querySelectorAll('button')].map(words);
  const press = async (d: Sent, name: string) => {
    [...row(d).querySelectorAll('button')].find((b) => words(b) === name)!.click();
    await settle();
  };
  const quick = () => page.all('[data-tile] b').map(words);
  const figures = () => page.all('ams-stat-card').map((c) => [words(c.querySelector('.ams-stat__label')), [...c.querySelectorAll('.ams-stat__value > *')].map(words).join(' ')]);
  const figureLinks = () => page.all('ams-stat-card').map((c) => c.querySelector('a')?.getAttribute('href') ?? null);
  const count = () => (page.byId('home-tasks-count') ? words(page.byId('home-tasks-count')) : null);
  const started = () => writes(w).map((c) => `${c.method} ${c.url}`);

  async function open(held: readonly string[] = COOK, at = '/kitchen', employeeId: string | null = 'e1'): Promise<void> {
    w = newWorld({ held, status: 'AwaitingMaterials' });
    const base = lineProviders(w);
    const one = (base.find((x) => (x as { provide?: unknown }).provide === HttpBackend) as { useValue: { handle(r: HttpRequest<unknown>): Observable<HttpResponse<unknown>> } }).useValue;
    const has = (p: string) => held.includes(p);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'kitchen', component: KitchenHomePage }, { path: '**', component: Elsewhere }]),
        ...base,
        { provide: PermissionService, useValue: { has, hasAny: (ps: readonly string[]) => ps.some(has), employeeId: () => employeeId } },
        {
          provide: HttpBackend,
          useValue: {
            handle: (req: HttpRequest<unknown>) => {
              if (req.method === 'GET' && [HOME, DECISIONS, FACETS, ORDERS].includes(req.url)) {
                reads.push(req.urlWithParams);
                return req.url in answers ? of(new HttpResponse({ body: answers[req.url] })) : throwError(() => new HttpErrorResponse({ status: 500 }));
              }
              const sent = one.handle(req);
              return hold && req.method === 'PUT' ? (hold as unknown as Observable<HttpResponse<unknown>>) : sent;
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
    localStorage.clear();
    reads = [];
    hold = null;
    answers = { [HOME]: home(410, 500, 77, 2), [DECISIONS]: decisions(), [FACETS]: { total: 9, facets: { status: { AwaitingMaterials: 3, Ready: 6 } } }, [ORDERS]: [order('p1', 'KitchenLine'), order('p2', 'Manual')] };
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  // ─── the page ───
  it('is one page: its title and day, the quick buttons, what waits, then the figures; no table and no period', async () => {
    answers[DECISIONS] = decisions(MISSING);
    await open();
    expect(page.all('h1').map(words)).toEqual(['المطبخ']);
    expect(page.all('h2').map(words)).toEqual(['بانتظار قرارك', 'أرقام اليوم']);
    const order = ['[data-tile]', '[data-attention-id]', 'ams-stat-card'].map((s) => root().querySelector(s)!);
    expect(order[0].compareDocumentPosition(order[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(order[1].compareDocumentPosition(order[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(root().querySelector('table, select, input')).toBeNull();
    expect(words(root())).not.toContain('نسخ تذكير');
  });

  // ─── the quick buttons ───
  it('a cook has three quick buttons, who manages purchases four, a reader none', async () => {
    await open(COOK);
    expect(quick()).toEqual(['بند إنتاج جديد', 'صرف وجبات', 'هدر جديد']);
    TestBed.resetTestingModule();
    await open(MANAGER);
    expect(quick()).toEqual(['بند إنتاج جديد', 'صرف وجبات', 'أمر شراء جديد', 'هدر جديد']);
    TestBed.resetTestingModule();
    await open([DASHBOARD]);
    expect(quick()).toEqual([]);
  });

  it.each([
    ['بند إنتاج جديد', '/kitchen/production?tab=lines&new=1'],
    ['صرف وجبات', '/kitchen/meals?tab=distributions&new=1'],
    ['أمر شراء جديد', '/kitchen/supply?tab=purchase-orders&new=1'],
    ['هدر جديد', '/kitchen/meals?tab=waste&new=1'],
  ])('«%s» opens its window', async (name, address) => {
    await open(MANAGER);
    page.all<HTMLElement>('[data-tile]').find((t) => words(t.querySelector('b')) === name)!.click();
    await settle();
    expect(url()).toBe(address);
  });

  // ─── the decisions ───
  it('lists every kind as the API ordered them, each with its one button and «تأجيل للغد»', async () => {
    const all = [MEALS, MISSING, DRAFT, DRAFT_BY_HAND, RECEIVE, FINISH, LEFT, NEW_KIND];
    answers[DECISIONS] = decisions(...all);
    await open(COOK);
    expect(rows().map((r) => r.getAttribute('data-attention-id'))).toEqual(all.map((d) => d.key));
    expect(all.map((d) => buttons(d)[0])).toEqual(['صرف', 'شراء المواد', 'تأكيد الأمر', 'فتح أمر الشراء', 'استلام', 'إنهاء الإنتاج', 'إرجاع للمخزن', 'تأجيل للغد']);
    expect(all.map((d) => buttons(d).length)).toEqual([2, 2, 2, 2, 2, 2, 2, 1]);
    expect(count()).toBe('8');
    expect(words(row(MEALS))).toContain('عاجل');
    expect(words(row(MISSING))).not.toContain('عاجل');
    // The API's detail names an order and a batch by number, and a line only by its name.
    expect(words(row(MISSING))).toContain('KPO_1');
    expect(words(row(DRAFT)).split('PO_1')).toHaveLength(2);
  });

  it('who may not act on a decision sees it with no button', async () => {
    answers[DECISIONS] = decisions(MEALS, MISSING, DRAFT, RECEIVE, FINISH);
    await open([DASHBOARD]);
    expect(rows().map((r) => [...r.querySelectorAll('button')].map(words))).toEqual(Array.from({ length: 5 }, () => ['تأجيل للغد']));
    // Nor is anything read that this person may not read.
    expect(reads.filter((r) => !r.startsWith(HOME) && !r.startsWith(DECISIONS))).toEqual([]);
  });

  it('meals about to expire open the hand-out with their batch', async () => {
    answers[DECISIONS] = decisions(MEALS);
    await open();
    await press(MEALS, 'صرف');
    expect(url()).toBe('/kitchen/meals?tab=distributions&new=1&batch=b1');
  });

  it('a line opens in its window at the step, and closing it reads the list and the figures again', async () => {
    answers[DECISIONS] = decisions(MISSING);
    await open();
    await press(MISSING, 'شراء المواد');
    expect(url()).toBe('/kitchen?open=l1');
    expect(page.byId('line-step')!.getAttribute('data-step')).toBe('buy');
    answers[DECISIONS] = decisions();
    answers[HOME] = home(411, 500, 77, 2);
    page.byId('drawer-close')!.click();
    await settle();
    expect(url()).toBe('/kitchen');
    expect(rows()).toEqual([]);
    expect(figures()[0][1]).toBe('411 من 500');
  });

  it('an address with a line opens that line on its tab', async () => {
    await open(COOK, '/kitchen?open=l1&at=materials');
    expect(words(root().querySelector('.ams-drawer h2'))).toBe('غداء الجمعة');
    TestBed.resetTestingModule();
    await open([DASHBOARD], '/kitchen?open=l1');
    expect(root().querySelector('.ams-drawer')).toBeNull();
    expect(w.calls.filter((c) => c.url.includes('/production-lines/l1'))).toEqual([]);
  });

  it('an order to receive opens its own window; an action in it and closing it read the page again', async () => {
    answers[DECISIONS] = decisions(RECEIVE);
    await open();
    await press(RECEIVE, 'استلام');
    expect(w.opened.map((o) => o.id)).toEqual(['p3']);
    for (const told of ['changed', 'closed'] as const) {
      reads = [];
      w.opened[0].options![told]!();
      await settle();
      expect(reads.map((r) => r.split('?')[0]).sort()).toEqual([HOME, DECISIONS, FACETS].sort());
    }
  });

  // ─── starting an order ───
  it('«تأكيد الأمر» starts the order from its row, once for a double press, and the row goes', async () => {
    answers[DECISIONS] = decisions(DRAFT, RECEIVE);
    await open();
    hold = new Subject();
    const button = [...row(DRAFT).querySelectorAll('button')].find((b) => words(b) === 'تأكيد الأمر')!;
    button.click();
    button.click();
    await settle();
    expect(started()).toEqual([`PUT ${ORDERS}/p1/send`]);
    expect([...row(DRAFT).querySelectorAll('button')].map((b) => b.disabled)).toEqual([true, true]);
    expect([...row(RECEIVE).querySelectorAll('button')].map((b) => b.disabled)).toEqual([false, false]);
    const now: Sent = { ...RECEIVE, key: 'PoReadyToReceive:p1:InProgress', entityId: 'p1' };
    answers[DECISIONS] = decisions(now, RECEIVE);
    hold.next(new HttpResponse({ body: null }));
    hold.complete();
    await settle();
    expect(rows().map((r) => r.getAttribute('data-attention-id'))).toEqual([now.key, RECEIVE.key]);
    expect(url()).toBe('/kitchen');
  });

  it('a refusal is said on the row, in the server\'s words, and goes with the next try', async () => {
    answers[DECISIONS] = decisions(DRAFT, RECEIVE);
    await open();
    w.refuse[`PUT ${ORDERS}/p1/send`] = 'لا يوجد مورد لهذا الأمر.';
    await press(DRAFT, 'تأكيد الأمر');
    expect(words(row(DRAFT).querySelector('[role="alert"]'))).toBe('لا يوجد مورد لهذا الأمر.');
    expect(row(RECEIVE).querySelector('[role="alert"]')).toBeNull();
    expect([...row(DRAFT).querySelectorAll('button')].map((b) => b.disabled)).toEqual([false, false]);
    w.refuse = {};
    answers[DECISIONS] = decisions(RECEIVE);
    await press(DRAFT, 'تأكيد الأمر');
    expect(started()).toHaveLength(2);
    expect(rows()).toHaveLength(1);
  });

  it('who manages the kitchen\'s purchases starts an order written by hand too', async () => {
    answers[DECISIONS] = decisions(DRAFT, DRAFT_BY_HAND);
    await open(MANAGER);
    expect([DRAFT, DRAFT_BY_HAND].map((d) => buttons(d)[0])).toEqual(['تأكيد الأمر', 'تأكيد الأمر']);
    expect(reads.filter((r) => r.startsWith(ORDERS))).toEqual([`${ORDERS}?status=Draft&kitchen=true`]);
  });

  it('the orders are read only for a draft one, and when that read fails the order can still be opened', async () => {
    answers[DECISIONS] = decisions(RECEIVE);
    await open();
    expect(reads.filter((r) => r.startsWith(ORDERS))).toEqual([]);
    TestBed.resetTestingModule();
    answers[DECISIONS] = decisions(DRAFT);
    delete answers[ORDERS];
    await open();
    await press(DRAFT, 'فتح أمر الشراء');
    expect(w.opened.map((o) => o.id)).toEqual(['p1']);
  });

  // ─── postponing ───
  it('«تأجيل للغد» hides the row in this browser until tomorrow, and it comes back sooner when its facts change', async () => {
    answers[DECISIONS] = decisions(MEALS, FINISH);
    await open();
    await press(MEALS, 'تأجيل للغد');
    expect(rows().map((r) => r.getAttribute('data-attention-id'))).toEqual([FINISH.key]);
    expect(count()).toBe('1');
    expect(JSON.parse(localStorage.getItem(STORED)!)).toEqual({ [MEALS.key]: addDays(TODAY, 1) });
    TestBed.resetTestingModule();
    await open();
    expect(rows()).toHaveLength(1);
    TestBed.resetTestingModule();
    const fewer: Sent = { ...MEALS, key: 'MealsExpiring:b1:12' };
    answers[DECISIONS] = decisions(fewer, FINISH);
    await open();
    expect(rows().map((r) => r.getAttribute('data-attention-id'))).toEqual([fewer.key, FINISH.key]);
  });

  it('keeps what people postponed before, shows it when its day comes, and lives with a broken value', async () => {
    answers[DECISIONS] = decisions(MEALS, FINISH);
    localStorage.setItem(STORED, JSON.stringify({ [MEALS.key]: addDays(TODAY, 1), [FINISH.key]: TODAY }));
    await open();
    expect(rows().map((r) => r.getAttribute('data-attention-id'))).toEqual([FINISH.key]);
    for (const broken of ['null', '[]', '{oops', '"x"']) {
      TestBed.resetTestingModule();
      localStorage.setItem(STORED, broken);
      await open();
      expect(rows(), broken).toHaveLength(2);
    }
  });

  it('with nothing waiting it says so; with rows only postponed it does not, and gives them back', async () => {
    await open();
    expect(words(page.byId('home-tasks-none'))).toBe('لا شيء ينتظر قرارك الآن.');
    expect(count()).toBe('0');
    TestBed.resetTestingModule();
    answers[DECISIONS] = decisions(MEALS);
    await open();
    await press(MEALS, 'تأجيل للغد');
    expect(words(root())).not.toContain('لا شيء ينتظر');
    expect(words(page.byId('home-tasks-none'))).toBe('كل ما ينتظرك مؤجل إلى الغد.');
    expect(count()).toBeNull();
    await page.press('إظهار المؤجلة (1)');
    expect(rows()).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(STORED)!)).toEqual({});
  });

  it('says when the API has more than it sent, and still says so when the ones it sent are postponed', async () => {
    answers[DECISIONS] = { total: 23, items: [MEALS, FINISH] };
    await open();
    expect(count()).toBe('23');
    expect(words(page.byId('home-more'))).toBe('المعروض أهم 2 من 23. يظهر الباقي بعد إنجاز المعروض.');
    // Under the list it is about, not among the figures.
    expect(page.byId('home-tasks')!.contains(page.byId('home-more'))).toBe(true);
    await press(MEALS, 'تأجيل للغد');
    expect(page.byId('home-tasks')!.contains(page.byId('home-postponed'))).toBe(true);
    await press(FINISH, 'تأجيل للغد');
    expect(count()).toBe('21');
    expect(words(page.byId('home-tasks-none'))).toBe('أجّلت كل المعروض، وما زال 21 غيره ينتظر.');
    expect(page.byId('home-more')).toBeNull();
  });

  it('decisions that failed to load are not «nothing»: it says so and tries again', async () => {
    delete answers[DECISIONS];
    await open();
    expect(words(page.byId('home-tasks'))).toContain('تعذّر تحميل ما ينتظر قرارك.');
    expect(count()).toBeNull();
    expect(words(root())).not.toContain('لا شيء ينتظر');
    answers[DECISIONS] = decisions(MISSING);
    await page.press('إعادة المحاولة');
    expect(rows()).toHaveLength(1);
  });

  // ─── the figures ───
  it('shows the four figures of today, each leading to its list', async () => {
    await open();
    expect(figures()).toEqual([['حصص اليوم', '410 من 500'], ['بنود تنتظر المواد', '3'], ['وجبات جاهزة', '77'], ['تنتهي خلال 24 ساعة', '2']]);
    expect(figureLinks()).toEqual(['/kitchen/production?tab=lines', '/kitchen/production?tab=lines&list=waiting', '/kitchen/meals?tab=batches', '/kitchen/meals?tab=batches&list=soon']);
    expect(reads.filter((r) => r.startsWith(HOME))).toEqual([`${HOME}?from=${TODAY}&to=${TODAY}&groupBy=day`]);
  });

  it('says the hours of the kitchen\'s setting on what ends soon', async () => {
    const said = home(410, 500, 77, 2);
    answers[HOME] = { ...said, readyMeals: { ...said.readyMeals, expiringHours: 48 } };
    await open();
    expect(figures()[3]).toEqual(['تنتهي خلال 48 ساعة', '2']);
  });

  it('«حصص اليوم» counts what the lines planned today made, not what ended today', async () => {
    answers[HOME] = { ...home(0, 500, 77, 2), kpis: { producedToday: kpi(60), producedOfPlannedToday: kpi(0), plannedToday: kpi(500) } };
    await open();
    expect(figures()[0]).toEqual(['حصص اليوم', '0 من 500']);
    expect(words(page.all('ams-stat-card')[0])).toContain('المنتج من المخطط');
  });

  it.each([['does not send', {}], ['sends as null', { producedOfPlannedToday: null }]])('«حصص اليوم» is «—» when the API %s its figure, and the others still show', async (_, sent) => {
    answers[HOME] = { ...home(0, 500, 77, 2), kpis: { producedToday: kpi(60), plannedToday: kpi(500), ...sent } };
    await open();
    expect(figures()).toEqual([['حصص اليوم', '—'], ['بنود تنتظر المواد', '3'], ['وجبات جاهزة', '77'], ['تنتهي خلال 24 ساعة', '2']]);
    expect(figureLinks()[0]).toBe('/kitchen/production?tab=lines');
    expect(page.byId('home-figures-failed')).toBeNull();
  });

  it('a status with no line is 0; a figure that failed is «—», never 0, and can be tried again', async () => {
    answers[FACETS] = { total: 1, facets: { status: { Ready: 1 } } };
    await open();
    expect(figures()[1][1]).toBe('0');
    TestBed.resetTestingModule();
    delete answers[FACETS];
    delete answers[HOME];
    await open();
    expect(figures().map(([, value]) => value)).toEqual(['—', '—', '—', '—']);
    expect(words(page.byId('home-figures-failed'))).toContain('تعذّر تحميل بعض الأرقام.');
    Object.assign(answers, { [HOME]: home(1, 2, 3, 4), [FACETS]: { total: 0, facets: { status: {} } } });
    await page.press('إعادة المحاولة');
    expect(figures().map(([, value]) => value)).toEqual(['1 من 2', '0', '3', '4']);
    expect(page.byId('home-figures-failed')).toBeNull();
  });

  it('a figure whose read is not this person\'s is left out, and one whose list is not theirs leads nowhere', async () => {
    await open([DASHBOARD]);
    expect(figures().map(([label]) => label)).toEqual(['حصص اليوم', 'وجبات جاهزة', 'تنتهي خلال 24 ساعة']);
    expect(figureLinks()).toEqual([null, null, null]);
    TestBed.resetTestingModule();
    await open([PRODUCTION]);
    expect(figures()).toHaveLength(4);
    expect(figureLinks()).toEqual(['/kitchen/production?tab=lines', '/kitchen/production?tab=lines&list=waiting', null, null]);
  });
});
