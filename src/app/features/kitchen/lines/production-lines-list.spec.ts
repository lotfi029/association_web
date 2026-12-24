import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ProductionLinesList } from './production-lines-list';

const SETTINGS = '/api/kitchen/settings';
const NO_DEFAULT = 'لا يوجد صندوق أو مخزن افتراضي';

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

  it('never reads them for who may not, and opens the window without defaults', async () => {
    await open('Kitchen.Production.View', 'Kitchen.Production.Create');
    http.expectNone(SETTINGS);
    expect(window_()?.textContent).toContain('بند إنتاج جديد');
    // Whether there are defaults is not known here, so the window does not say there are none.
    expect(window_()?.textContent).not.toContain(NO_DEFAULT);
    expect(harness.routeNativeElement!.querySelector<HTMLInputElement>('[data-testid="line-default-fund"]')?.checked).toBe(false);
  });

  it('waits for them for who may read them, and starts with the defaults', async () => {
    await open('Kitchen.Production.View', 'Kitchen.Production.Create', 'Kitchen.Settings.View');
    expect(window_()).toBeNull();
    http.expectOne(SETTINGS).flush({ defaultFundId: 'f1', defaultWarehouseId: 'w1' });
    await settle();
    expect(window_()).not.toBeNull();
    expect(harness.routeNativeElement!.querySelector<HTMLInputElement>('[data-testid="line-default-fund"]')?.checked).toBe(true);
  });
});
