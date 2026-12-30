import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { lineProviders, newWorld, writes, type LineWorld } from './line.fixture';
import { ProductionLinesList } from './production-lines-list';

const SETTINGS = '/api/kitchen/settings';

describe('ProductionLinesList: a line\'s window and the address', () => {
  let harness: RouterTestingHarness;
  let w: LineWorld;
  const q = (selector: string) => harness.routeNativeElement!.querySelector<HTMLElement>(selector);
  const url = () => TestBed.inject(Router).url;
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  const click = async (selector: string) => {
    q(selector)!.click();
    await settle();
  };
  async function open(at: string, world: Partial<LineWorld> = {}): Promise<void> {
    window.matchMedia ??= ((m: string) => ({ matches: false, media: m, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    w = newWorld(world);
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'lines', component: ProductionLinesList }]), ...lineProviders(w)] });
    harness = await RouterTestingHarness.create(at);
    await settle();
  }

  it('a row opens its line, and the address follows the line, its tab and its closing', async () => {
    await open('/lines?tab=lines');
    expect(q('[role="dialog"]')).toBeNull();
    await click('ams-list-frame tbody tr');
    expect(q('.ams-drawer h2')!.textContent).toBe('غداء الجمعة');
    expect(url()).toBe('/lines?tab=lines&open=l1');
    await click('[data-inner-tab-id="materials"]');
    expect(url()).toBe('/lines?tab=lines&open=l1&at=materials');
    await click('[data-testid="drawer-close"]');
    expect([url(), q('[role="dialog"]')]).toEqual(['/lines?tab=lines', null]);
  });

  it('after the window the list shows the line as it is now', async () => {
    await open('/lines?tab=lines&open=l1&at=materials');
    expect(q('ams-list-frame tbody tr')!.textContent).toContain('جاهز للإنتاج');
    w.status = 'AwaitingMaterials';
    await click('[data-testid="drawer-close"]');
    expect(q('ams-list-frame tbody tr')!.textContent).toContain('بانتظار المواد');
  });

  // association_docs#300: a notification opens a line by its address, over the list or from any other page.
  it.each([
    ['AwaitingMaterials', 'buy', 'شراء المواد'],
    ['Ready', 'start', 'بدء الإنتاج'],
    ['InProduction', 'finish', 'إنهاء الإنتاج'],
    ['Produced', 'return', 'إرجاع للمخزن'],
  ])('an address opens a line that is %s at its action, and sends nothing', async (status, step, button) => {
    await open('/lines?tab=lines&open=l1', { status, toBuy: 3, ...(status === 'Produced' ? { runCount: 1, retained: 2 } : {}) });
    expect([q('[data-testid="line-step"]')!.dataset['step'], q('[data-testid="line-main"]')!.textContent!.trim()]).toEqual([step, button]);
    expect(writes(w)).toEqual([]);
  });

  it('a row\'s button runs its step for its own line only, not for the next one an address opens', async () => {
    await open('/lines?tab=lines');
    await click('[data-testid="line-do-KPO_0001"] button');
    const start = [['POST', '/api/kitchen/production-lines/l1/start']];
    expect(writes(w).map((c) => [c.method, c.url])).toEqual(start);
    await harness.navigateByUrl('/lines?tab=lines&open=l2');
    await settle();
    expect(q('[data-testid="line-main"]')!.textContent!.trim()).toBe('بدء الإنتاج');
    expect(writes(w).map((c) => [c.method, c.url])).toEqual(start);
  });

  it('an address opens the line on its tab', async () => {
    await open('/lines?open=l1&at=log');
    expect(q('[role="tabpanel"]:not([hidden])')!.id).toBe('tabpanel-line-log');
  });
});

describe('ProductionLinesList: `?new=1` and the production settings', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  const window_ = (): HTMLElement | null => harness.routeNativeElement!.querySelector('[role="dialog"]');
  const settle = async (): Promise<void> => {
    harness.detectChanges();
    await new Promise((r) => setTimeout(r));
    harness.detectChanges();
  };

  async function open(...held: string[]): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'lines', component: ProductionLinesList }]),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (list: string[]) => list.some((p) => held.includes(p)) } },
        { provide: ReferenceStore, useValue: { meals: () => new Map(), activeMeals: () => new Map() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create('/lines?new=1');
    await settle();
  }

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });

  /** The labels of the window's fields: one with no default is asked for, one with a default is under the details. */
  const labels = (): (string | undefined)[] => [...window_()!.querySelectorAll('label')].map((l) => l.textContent?.trim());

  it('never reads them for who may not, and the window asks for the warehouse', async () => {
    await open('Kitchen.Production.View', 'Kitchen.Production.Create');
    http.expectNone(SETTINGS);
    http.expectOne('/api/kitchen/warehouses').flush([]);
    await settle();
    expect(window_()?.textContent).toContain('بند إنتاج جديد');
    expect(labels()).toEqual(expect.arrayContaining(['المخزن']));
  });

  it('reads them as the window opens for who may, and starts with the defaults', async () => {
    await open('Kitchen.Production.View', 'Kitchen.Production.Create', 'Kitchen.Settings.View');
    expect(window_()).not.toBeNull();
    http.expectOne(SETTINGS).flush({ defaultWarehouseId: 'w1' });
    await settle();
    expect(labels()).toContain('عدد الحصص');
    expect(labels()).not.toContain('المخزن');
  });
});
