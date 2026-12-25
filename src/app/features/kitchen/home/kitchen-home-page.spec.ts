import { HttpBackend, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { PermissionService } from '@core/permissions/permission.service';
import { addDays, plainText, todayCairo } from '@util/date';
import { KitchenHomePage } from './kitchen-home-page';

const DASHBOARD = 'Kitchen.Dashboard.View';
const PRODUCTION = 'Kitchen.Production.View';
const OVERVIEW = '/api/kitchen/reports/overview';
const kpi = (value: number) => ({ value, previous: null, changePercent: null });

const FIGURES = {
  home: { kpis: { producedInPeriod: kpi(410), distributedInPeriod: kpi(390) } },
  production: { planned: 500, planPercent: 82, distributedPercent: 95, lateCount: 1 },
  cost: null,
  meals: { onHand: 77, expiring: 0, wasted: 15, expiredNotWrittenOff: 0 },
};
const DECISIONS = {
  total: 2,
  items: [
    { kind: 'PoReceive', severity: 'Warning', titleAr: 'أمر شراء ينتظر الاستلام', detailAr: 'من مورد الحبوب', key: 'po', entityId: 'po1', entityNumber: 'PO-1', actions: ['receive'] },
    { kind: 'LineReady', severity: 'Info', titleAr: 'بند جاهز', detailAr: 'غداء السبت', key: 'line', entityId: 'l1', entityNumber: 'PL-1', actions: ['openLine'] },
  ],
};

/** association_docs#102: the insights are a report now; what waits, the week's figures and the ways on stay here. */
describe('KitchenHomePage', () => {
  let calls: HttpRequest<unknown>[];
  let orders: string[];

  beforeEach(() => {
    calls = [];
    orders = [];
    localStorage.clear();
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });

  const open = async (held: readonly string[]) => {
    const has = (p: string) => held.includes(p);
    const handle = (req: HttpRequest<unknown>) => {
      calls.push(req);
      return of(new HttpResponse({ body: req.url === OVERVIEW ? FIGURES : req.url === '/api/kitchen/decisions' ? DECISIONS : [] }));
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'kitchen', component: KitchenHomePage }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PURCHASE_ORDER_WINDOW, useValue: { open: (id: string) => orders.push(id) } },
        { provide: PermissionService, useValue: { has, hasAny: (ps: readonly string[]) => ps.some(has), employeeId: () => 'e1' } },
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/kitchen', KitchenHomePage);
    const el = harness.routeNativeElement!;
    await new Promise((r) => setTimeout(r, 5));
    harness.detectChanges();
    const links = () => Object.fromEntries([...el.querySelectorAll('[data-testid="home-quick"] a')].map((a) => [a.textContent!.trim(), a.getAttribute('href')]));
    return { el, links };
  };

  it.each([[DASHBOARD], [PRODUCTION]])('a holder of %s alone sees what waits and the last seven days\' figures', async (permission) => {
    const { el } = await open([permission]);
    const today = todayCairo();
    const asked = calls.find((c) => c.url === OVERVIEW)!.params;
    expect([asked.get('from'), asked.get('to')]).toEqual([addDays(today, -6), today]);
    expect(el.querySelectorAll('[data-testid="home-decision"]').length).toBe(2);
    expect(plainText(el.querySelector('[data-testid="home-tile-produced"]')!.textContent)).toContain('410');
    expect(el.querySelectorAll('[data-testid^="home-tile-"]').length).toBe(5);
  });

  it('holds no insight: no period to pick, no tables, no sections', async () => {
    const { el } = await open([DASHBOARD, PRODUCTION, 'Kitchen.Costing.View']);
    expect(el.querySelector('table, [data-testid="home-period"], [data-testid="home-sections"], [data-testid="home-notes"]')).toBeNull();
    expect(el.querySelector('h1')!.textContent).not.toContain('تقارير');
  });

  it('leads to the summary, to the board for who may open it, and to all reports for who may run them', async () => {
    expect((await open([DASHBOARD])).links()).toEqual({ 'ملخص المطبخ': '/reports?m=kitchen&r=overview' });
    TestBed.resetTestingModule();
    const { links } = await open([PRODUCTION, 'Kitchen.Reports.View']);
    expect(links()).toEqual({
      'اللوحة التشغيلية': '/kitchen?tab=board',
      'ملخص المطبخ': '/reports?m=kitchen&r=overview',
      'كل تقارير المطبخ': '/reports?m=kitchen',
    });
  });

  it('a decision still has its button, and only for who may press it', async () => {
    const buttons = (el: HTMLElement) => [...el.querySelectorAll('[data-testid="home-decision"] button')].map((b) => b.textContent!.trim());
    expect(buttons((await open([DASHBOARD])).el)).toEqual(['تأجيل للغد', 'تأجيل للغد']);
    TestBed.resetTestingModule();
    const { el } = await open([PRODUCTION, 'Kitchen.Purchases.Receive']);
    expect(buttons(el)).toEqual(['استلام', 'تأجيل للغد', 'فتح البند', 'تأجيل للغد']);
    el.querySelector<HTMLElement>('[data-testid="home-decision"] button')!.click();
    expect(orders).toEqual(['po1']);
  });
});