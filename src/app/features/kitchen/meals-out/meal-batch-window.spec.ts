import { HttpTestingController } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MealBatchSummary } from '@data/kitchen/models/kv2.model';
import { BATCHES, CONFIRM, COOK, handOutProviders, mealBatch, reader, refusal, screen, words } from './hand-out.fixture';
import { MealBatchPage } from './meal-batch-page';
import { MealBatchWindow } from './meal-batch-window';

const WAREHOUSES = '/api/kitchen/lookups/warehouses';
const MOVES = '/api/kitchen/production-lines/pl1/meals';
const WASTER = [...COOK, 'Kitchen.MealWaste.Create', 'Kitchen.MealWaste.View'];
const MAIN = [
  { id: 'wh1', code: 'W1', nameAr: 'المخزن الرئيسي', isActive: true, fundId: null },
  { id: 'wh2', code: 'W2', nameAr: 'مخزن الفرع', isActive: true, fundId: null },
  { id: 'wh3', code: 'W3', nameAr: 'مخزن مغلق', isActive: false, fundId: null },
];

describe('MealBatchWindow: one batch of ready meals', () => {
  let fixture: ComponentFixture<MealBatchWindow>;
  let http: HttpTestingController;
  let changed: number;
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  const page = reader(root, settle);
  const offered = (): string[] => page.buttons().filter((b) => ['صرف', 'هدر', 'نقل إلى مخزن', 'إرجاع للمطبخ', 'حذف'].includes(b));

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(held: readonly string[], batch: MealBatchSummary = mealBatch()): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }]), ...handOutProviders(held)] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MealBatchWindow);
    changed = 0;
    fixture.componentInstance.changed.subscribe(() => changed++);
    fixture.componentRef.setInput('batchId', batch.id);
    await settle();
    http.expectOne(`${BATCHES}/${batch.id}`).flush(batch);
    await settle();
  }

  /** Opens one of the two moves; the line's batches and the warehouses are read then, not before. */
  async function startMove(name: string, batches: readonly MealBatchSummary[]): Promise<void> {
    http.expectNone((r) => r.url === WAREHOUSES);
    await page.press(name);
    http.expectOne((r) => r.url === WAREHOUSES && r.params.get('kind') === 'Main').flush(MAIN);
    http.expectOne((r) => r.url === BATCHES && r.params.get('lineId') === 'pl1').flush(batches);
    await settle();
  }

  it('says what was made, handed out, wasted, moved and left', async () => {
    await open(COOK, mealBatch({ distributed: 20, wasted: 8, inWarehouse: 10 }));
    const figures = page.all('[data-kpi]').map((k) => [words(k.querySelector('.ams-kpi__label')), words(k.querySelector('.ams-kpi__value'))]);
    expect(figures).toEqual([['بقي', '62'], ['صُرف', '20'], ['هُدر', '8'], ['في المخازن', '10'], ['أُنتج', '100']]);
  });

  it('a hidden cost is «—», never 0', async () => {
    await open(COOK);
    expect(words(page.byId('meal-batch-facts'))).toContain('تكلفة الحصة—');
    await open(COOK, mealBatch({ unitCost: 12.5, materialsUnitCost: 10, otherUnitCost: 2.5 }));
    expect(words(page.byId('meal-batch-facts'))).toContain('12.50');
  });

  it('names the sponsor of a batch that has one', async () => {
    await open(COOK, mealBatch({ sponsorSupplierId: 's1' }));
    expect(words(page.byId('meal-batch-facts'))).toContain('الكفيلأحمد سالم');
    await open(COOK);
    expect(words(page.byId('meal-batch-facts'))).not.toContain('الكفيل');
  });

  it('the line is a link only for who may open it', async () => {
    await open(COOK, mealBatch({ lineNameAr: 'غداء الجمعة' }));
    expect(words(root())).toContain('غداء الجمعة');
    expect(page.all('a[href*="/kitchen/lines/"]')).toEqual([]);
    await open([...COOK, 'Kitchen.Production.View'], mealBatch({ lineNameAr: 'غداء الجمعة' }));
    expect(page.all('a[href*="/kitchen/lines/"]').map(words)).toEqual(['غداء الجمعة']);
  });

  it('offers each step only when it can be done, and only to who may do it', async () => {
    const all = [...WASTER, 'Kitchen.MealWaste.Delete'];
    await open(all, mealBatch({ inWarehouse: 5 }));
    expect(offered()).toEqual(['صرف', 'هدر', 'نقل إلى مخزن', 'إرجاع للمطبخ', 'حذف']);
    await open(all, mealBatch({ status: 'Expired' }));
    expect(offered()).toEqual(['هدر', 'حذف']);
    await open(all, mealBatch({ status: 'Depleted', remaining: 0, inWarehouse: 5 }));
    expect(offered()).toEqual(['إرجاع للمطبخ', 'حذف']);
    await open(['Kitchen.Stock.View'], mealBatch({ inWarehouse: 5 }));
    expect(offered()).toEqual([]);
    await open(COOK.filter((p) => p !== CONFIRM), mealBatch({ inWarehouse: 5 }));
    expect(offered()).toEqual(['صرف']);
  });

  it.each([
    ['صرف', 'Kitchen.MealDistributions.View'],
    ['هدر', 'Kitchen.MealWaste.View'],
  ])('«%s» is not there for who may not open its tab', async (button, view) => {
    await open(WASTER);
    expect(offered()).toContain(button);
    await open(WASTER.filter((p) => p !== view));
    expect(offered()).not.toContain(button);
  });

  it('«صرف» and «هدر» open their forms with this batch chosen', async () => {
    await open(WASTER);
    await page.press('صرف');
    expect(TestBed.inject(Router).url).toBe('/kitchen/meals?tab=distributions&new=1&meal=m1&batch=b1');
    await page.press('هدر');
    expect(TestBed.inject(Router).url).toBe('/kitchen/meals?tab=waste&new=1&batch=b1');
  });

  it('«نقل إلى مخزن» moves servings to a warehouse, inside the window', async () => {
    await open(COOK);
    await startMove('نقل إلى مخزن', [mealBatch()]);
    expect(page.all('[role="dialog"]')).toHaveLength(1);
    expect(page.field('عدد الحصص').value).toBe('62');
    expect(page.all('option').map(words)).not.toContain('مخزن مغلق');
    await page.type(page.field('عدد الحصص'), '20');
    await page.type(page.field('المخزن'), 'wh2');
    await page.press('تأكيد النقل');
    const sent = http.expectOne({ method: 'POST', url: `${MOVES}/to-warehouse` });
    expect(sent.request.body).toEqual({ quantity: 20, warehouseId: 'wh2', notes: null });
    sent.flush({});
    await settle();
    http.expectOne(`${BATCHES}/b1`).flush(mealBatch({ remaining: 42, inWarehouse: 20 }));
    await settle();
    expect(page.byId('meal-batch-move')).toBeNull();
    expect(offered()).toContain('إرجاع للمطبخ');
    expect(changed).toBe(1);
  });

  it('refuses more than there is, and a move with no warehouse, before sending', async () => {
    await open(COOK);
    await startMove('نقل إلى مخزن', [mealBatch()]);
    await page.type(page.field('عدد الحصص'), '63');
    await page.type(page.field('المخزن'), 'wh1');
    await page.press('تأكيد النقل');
    expect(words(root().querySelector('.refusal'))).toBe('أدخل عدد حصص صحيحًا من 1 إلى 62.');
    await page.type(page.field('عدد الحصص'), '5');
    await page.type(page.field('المخزن'), '');
    await page.press('تأكيد النقل');
    expect(words(root().querySelector('.refusal'))).toBe('اختر المخزن.');
    http.expectNone({ method: 'POST', url: `${MOVES}/to-warehouse` });
  });

  it('«إرجاع للمطبخ» brings them back, and a refusal is said in the server\'s words with what was typed kept', async () => {
    const batch = mealBatch({ status: 'Depleted', remaining: 0, inWarehouse: 30 });
    await open(COOK, batch);
    await startMove('إرجاع للمطبخ', [batch]);
    expect(page.field('عدد الحصص').value).toBe('30');
    await page.type(page.field('المخزن'), 'wh1');
    await page.press('تأكيد الإرجاع');
    const why = refusal('Stock.Insufficient', 'الرصيد في المخزن لا يكفي.');
    http.expectOne({ method: 'POST', url: `${MOVES}/from-warehouse` }).flush(why.body, why.options);
    await settle();
    http.expectOne(`${BATCHES}/b1`).flush(batch);
    await settle();
    expect(words(root().querySelector('.refusal'))).toBe('الرصيد في المخزن لا يكفي.');
    expect(page.field('عدد الحصص').value).toBe('30');
  });

  it('an answer that comes after another batch was opened changes nothing on it', async () => {
    await open(COOK);
    const why = refusal('Stock.Insufficient', 'الرصيد في المخزن لا يكفي.');
    for (const refused of [true, false]) {
      fixture.componentRef.setInput('batchId', 'b1');
      await settle();
      http.match(`${BATCHES}/b1`).forEach((r) => r.flush(mealBatch()));
      await settle();
      await startMove('نقل إلى مخزن', [mealBatch()]);
      await page.type(page.field('المخزن'), 'wh1');
      await page.press('تأكيد النقل');
      const sent = http.expectOne({ method: 'POST', url: `${MOVES}/to-warehouse` });

      // Another batch of the same line, and a move typed on it.
      fixture.componentRef.setInput('batchId', 'b2');
      await settle();
      expect(page.byId('meal-batch-move')).toBeNull();
      http.expectOne(`${BATCHES}/b2`).flush(mealBatch({ id: 'b2', remaining: 8 }));
      await settle();
      await startMove('نقل إلى مخزن', [mealBatch({ id: 'b2', remaining: 8 })]);
      await page.type(page.field('عدد الحصص'), '3');

      const before = changed;
      if (refused) sent.flush(why.body, why.options);
      else sent.flush({});
      await settle();
      expect(root().querySelector('.refusal')).toBeNull();
      expect(page.field('عدد الحصص').value).toBe('3');
      expect(changed).toBe(before + 1);
      http.match(`${BATCHES}/b2`).forEach((r) => r.flush(mealBatch({ id: 'b2', remaining: 8 })));
      await settle();
      expect(page.field('عدد الحصص').value).toBe('3');
    }
  });

  it('says so when the line has other batches the servings may come from', async () => {
    await open(COOK);
    await startMove('نقل إلى مخزن', [mealBatch(), mealBatch({ id: 'b2', remaining: 8 }), mealBatch({ id: 'b3', remaining: 9, status: 'Expired' })]);
    expect(words(page.byId('meal-batch-move'))).toContain('المتاح للنقل 70 حصة');
    expect(words(page.byId('meal-batch-move'))).toContain('الأقرب انتهاءً أولًا');
  });

  it('its page shows the same record and steps, with the way back to the list', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'kitchen/meal-batches/:id', component: MealBatchPage }]), ...handOutProviders(COOK)] });
    http = TestBed.inject(HttpTestingController);
    const harness = await RouterTestingHarness.create('/kitchen/meal-batches/b1');
    fixture = harness.fixture as unknown as ComponentFixture<MealBatchWindow>;
    await settle();
    http.expectOne(`${BATCHES}/b1`).flush(mealBatch());
    await settle();
    expect(page.all('[role="dialog"]')).toEqual([]);
    expect(words(page.byId('record-name'))).toBe('عدس بالخضار');
    expect(page.byId('record-back')?.getAttribute('href')).toBe('/kitchen/meals?tab=batches');
    expect(offered()).toEqual(['صرف', 'نقل إلى مخزن']);
  });
  it('a batch that is not there says so, and a failed read can be tried again', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...handOutProviders(COOK)] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MealBatchWindow);
    fixture.componentRef.setInput('batchId', 'x');
    await settle();
    http.expectOne(`${BATCHES}/x`).flush(null, { status: 404, statusText: 'x' });
    await settle();
    expect(words(root())).toContain('هذه الدفعة غير موجودة.');
    fixture.componentRef.setInput('batchId', 'y');
    await settle();
    http.expectOne(`${BATCHES}/y`).flush(null, { status: 500, statusText: 'x' });
    await settle();
    expect(page.buttons()).toContain('إعادة المحاولة');
  });
});
