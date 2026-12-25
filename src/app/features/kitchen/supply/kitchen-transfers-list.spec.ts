import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { KitchenTransferItem, ReceivedTransferItem } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { handOutProviders, reader, refusal, screen, words } from '../meals-out/hand-out.fixture';
import { KitchenTransfersList } from './kitchen-transfers-list';

const SEES = 'Kitchen.Deliveries.View';
const RECEIVES = 'Kitchen.Deliveries.Receive';

const sent = (over: Partial<ReceivedTransferItem> = {}): ReceivedTransferItem => ({
  documentLineId: 'd1', itemId: 'i1', sentQty: 5, receivedQty: 0, rate: null, transitLossQty: 0, transitLossValue: null, ...over,
});
const transfer = (over: Partial<KitchenTransferItem> = {}): KitchenTransferItem => ({
  documentId: 't1', number: 'ST_000031', status: 'InTransit', sourceWarehouseId: 'wh1', materialRequestId: 'r1', materialRequestNumber: 'KMR_000004', lineId: 'pl1',
  lineNumber: 'KPO_000140', dispatchedAtUtc: '2026-12-24T09:00:00Z', receivedAtUtc: null, shortfallReason: null, lines: [sent(), sent({ documentLineId: 'd2', itemId: 'i2', sentQty: 2 })], ...over,
});

describe('KitchenTransfersList: receiving an old transfer', () => {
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
  const windows = () => page.all('[role="dialog"]');
  const answer = async (rows: readonly KitchenTransferItem[]) => {
    http.match((r) => r.method === 'GET').forEach((r) => r.flush(rows));
    await settle();
  };

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(held: readonly string[], rows = [transfer()]): Promise<void> {
    const items = new Map([['i1', { id: 'i1', nameAr: 'بصل' }], ['i2', { id: 'i2', nameAr: 'أرز' }]]);
    const warehouses = new Map([['wh1', { id: 'wh1', nameAr: 'المخزن الرئيسي' }]]);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'kitchen/supply', component: KitchenTransfersList }]),
        ...handOutProviders(held),
        { provide: ReferenceStore, useValue: { items: signal(items), warehouses: signal(warehouses), resolveItems: () => undefined, resolveWarehouses: () => undefined } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create('/kitchen/supply?open=t1');
    await settle();
    await answer(rows);
  }

  it("happens in the transfer's own window, filled as sent, and a shortfall asks why", async () => {
    await open([SEES, RECEIVES]);
    expect(windows()).toHaveLength(1);
    expect([page.field('المستلَم').value, page.field('المستلَم', 1).value]).toEqual(['5', '2']);
    expect(page.has('سبب النقص')).toBe(false);
    await page.type(page.field('المستلَم'), '3');
    await page.press('تأكيد الاستلام');
    expect(words(windows()[0])).toContain('اكتب سبب النقص.');
    await page.type(page.field('سبب النقص'), 'انسكب في الطريق');
    await page.press('تأكيد الاستلام');
    expect(windows()).toHaveLength(1);
    const post = http.expectOne((r) => r.method === 'POST');
    expect(post.request.url).toContain('t1');
    expect(post.request.body).toEqual({ lines: [{ documentLineId: 'd1', receivedQty: 3 }, { documentLineId: 'd2', receivedQty: 2 }], shortfallReason: 'انسكب في الطريق' });
    post.flush({ documentId: 't1', number: 'ST_000031', lines: [] });
    await settle();
    await answer([transfer({ status: 'Submitted', receivedAtUtc: '2026-12-25T09:00:00Z', shortfallReason: 'انسكب في الطريق', lines: [sent({ receivedQty: 3, transitLossQty: 2 })] })]);
    expect(page.buttons()).not.toContain('تأكيد الاستلام');
    expect(words(windows()[0])).toContain('انسكب في الطريق');
  });

  it('more than was sent is refused before it is sent, and a refusal of the server is shown there', async () => {
    await open([SEES, RECEIVES]);
    await page.type(page.field('المستلَم'), '6');
    await page.press('تأكيد الاستلام');
    expect(words(windows()[0])).toContain('الكمية المستلمة من «بصل» بين 0 والمرسَل');
    http.expectNone((r) => r.method === 'POST');
    await page.type(page.field('المستلَم'), '5');
    await page.press('تأكيد الاستلام');
    const { body, options } = refusal('Transfer.Received', 'استُلم التحويل من قبل.');
    http.expectOne((r) => r.method === 'POST').flush(body, options);
    await settle();
    expect(words(windows()[0])).toContain('استُلم التحويل من قبل.');
  });

  it('a quantity of three decimals is received as typed', async () => {
    await open([SEES, RECEIVES], [transfer({ lines: [sent({ sentQty: 1.005 }), sent({ documentLineId: 'd2', itemId: 'i2', sentQty: 20 })] })]);
    await page.type(page.field('المستلَم', 1), '16.1');
    await page.type(page.field('سبب النقص'), 'انسكب');
    await page.press('تأكيد الاستلام');
    expect(http.expectOne((r) => r.method === 'POST').request.body.lines).toEqual([{ documentLineId: 'd1', receivedQty: 1.005 }, { documentLineId: 'd2', receivedQty: 16.1 }]);
  });

  it('a refusal that comes after another transfer was opened is not said on it', async () => {
    await open([SEES, RECEIVES], [transfer(), transfer({ documentId: 't2', number: 'ST_000032' })]);
    await page.press('تأكيد الاستلام');
    const late = http.expectOne((r) => r.method === 'POST');
    await harness.navigateByUrl('/kitchen/supply?open=t2');
    await settle();
    await page.type(page.field('المستلَم'), '4');
    const { body, options } = refusal('Transfer.Received', 'استُلم التحويل من قبل.');
    late.flush(body, options);
    await settle();
    expect(words(windows()[0])).toContain('ST_000032');
    expect(words(windows()[0])).not.toContain('استُلم التحويل من قبل.');
    expect(page.field('المستلَم').value).toBe('4');
  });

  it('who may not receive reads it only', async () => {
    await open([SEES]);
    expect(words(windows()[0])).toContain('بصل');
    expect(page.has('المستلَم')).toBe(false);
    expect(page.buttons()).not.toContain('تأكيد الاستلام');
  });
});
