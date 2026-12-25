import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MaterialRequestSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { handOutProviders, reader, refusal, screen, words } from '../meals-out/hand-out.fixture';
import { MaterialRequestsList } from './material-requests-list';

const REQUESTS = '/api/kitchen/material-requests';
const request = (id: string, number: string) =>
  ({
    id, number, lineId: 'pl1', lineNumber: 'KPO_000140', status: 'Submitted', sourceWarehouseId: null, neededBy: '2026-12-26', transferDocumentNumber: null, transferStatus: null,
    purchaseOrderNumber: null, purchaseOrderStatus: null, requestedDeliveryDate: null, rejectReason: null, lines: [],
  }) as unknown as MaterialRequestSummary;

describe('MaterialRequestsList: cancelling a request', () => {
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
  const move = async (id: string): Promise<void> => {
    await harness.navigateByUrl(`/kitchen/supply?open=${id}`);
    await settle();
  };

  beforeEach(async () => {
    localStorage.clear();
    screen();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'kitchen/supply', component: MaterialRequestsList }]),
        ...handOutProviders(['Kitchen.MaterialRequests.View', 'Kitchen.MaterialRequests.Cancel']),
        { provide: ReferenceStore, useValue: { warehouses: signal(new Map()), resolveWarehouses: () => undefined } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create('/kitchen/supply?open=r1');
    await settle();
    http.expectOne(REQUESTS).flush([request('r1', 'KMR_000001'), request('r2', 'KMR_000002')]);
    await settle();
  });
  afterEach(() => TestBed.resetTestingModule());

  async function cancel(): Promise<void> {
    await page.press('إلغاء الطلب');
    await page.type(page.field('السبب'), 'تكرر الطلب');
    await page.press('إلغاء الطلب', 1);
  }

  it('says why it was refused, in its own window', async () => {
    await cancel();
    const why = refusal('Request.PurchaseLive', 'أُرسل أمر الشراء للمورد.');
    http.expectOne({ method: 'POST', url: `${REQUESTS}/r1/cancel` }).flush(why.body, why.options);
    await settle();
    expect(words(root())).toContain('أُرسل أمر الشراء للمورد.');
  });

  it('a refusal that comes after another request was opened is not said on it', async () => {
    await cancel();
    const late = http.expectOne({ method: 'POST', url: `${REQUESTS}/r1/cancel` });
    await move('r2');
    expect(page.byId('kmr-cancel')!.querySelector('button')!.disabled).toBe(false);
    const why = refusal('Request.PurchaseLive', 'أُرسل أمر الشراء للمورد.');
    late.flush(why.body, why.options);
    await settle();
    expect(words(root())).not.toContain('أُرسل أمر الشراء للمورد.');
  });

  it('the reason being written goes when another request is opened', async () => {
    await page.press('إلغاء الطلب');
    expect(page.has('السبب')).toBe(true);
    await move('r2');
    expect(page.has('السبب')).toBe(false);
  });
});
