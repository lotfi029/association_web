import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MealBatchSummary, MealWasteSummary } from '@data/kitchen/models/kv2.model';
import { BATCHES, COOK as HAND_OUT_COOK, handOutProviders, mealBatch, mealWaste, reader, refusal, screen, VIEW as HAND_OUT_VIEW, WASTE, words } from './hand-out.fixture';
import { MealWasteList } from './meal-waste-list';

const VIEW = 'Kitchen.MealWaste.View';
const CREATE = 'Kitchen.MealWaste.Create';
const COOK = [...HAND_OUT_COOK, VIEW, CREATE];

const BY_HAND = mealWaste({ id: 'hand', number: 'KMX_000001' });
const BY_JOB = mealWaste({ id: 'job', number: 'KMX_000002', reason: 'Expired', employeeId: null, quantity: 5 });
const SHORT = mealWaste({ id: 'short', number: 'KMX_000003', reason: 'Other', sourceDistributionId: 'd1', notes: 'انسكبت حصة', quantity: 1 });
const CANCELLED = mealWaste({ id: 'cancelled', number: 'KMX_000004', reason: 'Expired', sourceDistributionId: 'd2', mealBatchId: 'old', batchNumber: 'KMB_000001' });
const EXPIRED = mealBatch({ id: 'b2', number: 'KMB_000009', mealId: 'm2', mealNameAr: 'أرز بالدجاج', status: 'Expired', useByUtc: '2026-12-20T08:00:00Z', remaining: 7 });

describe('MealWasteList: «الهدر»', () => {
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
  const url = (): string => TestBed.inject(Router).url;
  const refused = (): string => words(root().querySelector('.refusal'));
  const flushBatches = async (batches: readonly MealBatchSummary[]): Promise<void> => {
    http.match((r) => r.url === BATCHES).forEach((r) => r.flush(batches));
    await settle();
  };

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(held: readonly string[], query = '', shown: readonly MealWasteSummary[] = [BY_HAND, BY_JOB, SHORT, CANCELLED], batches = [mealBatch(), EXPIRED, mealBatch({ id: 'b3', remaining: 0, status: 'Depleted' })]): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'kitchen/meals', component: MealWasteList }]), ...handOutProviders(held)] });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create(`/kitchen/meals${query}`);
    await settle();
    http.expectOne((r) => r.method === 'GET' && r.url === WASTE).flush(shown);
    await flushBatches(batches);
    await settle();
  }

  describe('the list', () => {
    it('each row names its meal, and says where the waste came from', async () => {
      await open(COOK);
      const rows = page.all('[data-row-id]').map((r) => [words(r.querySelector('strong')), words(r.querySelectorAll('td')[3])]);
      expect(rows).toEqual([
        ['عدس بالخضار', 'يدوي'],
        ['عدس بالخضار', 'تلقائي: انتهت الصلاحية'],
        ['عدس بالخضار', 'نقص عند التسليم'],
        ['KMB_000001', 'صرف أُلغي بعد انتهاء الصلاحية'],
      ]);
    });

    it('who may not see the batches reads their numbers, and nothing is asked for that would be refused', async () => {
      await open([VIEW]);
      http.expectNone((r) => r.url === BATCHES);
      expect(words(page.all('[data-row-id]')[0].querySelector('strong'))).toBe('KMB_000062');
      expect(page.buttons()).not.toContain('هدر جديد');
    });

    it('«تصفية» narrows by reason and by source, and the search finds a meal', async () => {
      await open(COOK);
      await page.press('تصفية');
      await page.type(page.field('المصدر'), 'expiry');
      expect(page.all('[data-row-id]').map((r) => r.getAttribute('data-row-id'))).toEqual(['job']);
      await page.type(page.field('المصدر'), '');
      await page.type(page.field('السبب'), 'Spoiled');
      expect(page.all('[data-row-id]').map((r) => r.getAttribute('data-row-id'))).toEqual(['hand']);
      await page.type(page.field('السبب'), '');
      await page.type(root().querySelector<HTMLInputElement>('input[type="search"]')!, 'خضار');
      expect(page.all('[data-row-id]')).toHaveLength(3);
    });

    it('on a phone each record is a card', async () => {
      screen(true);
      await open(COOK);
      expect(page.all('table')).toEqual([]);
      expect(page.all('[data-row-id]')).toHaveLength(4);
    });

    it('says so when there is none, and when the read failed', async () => {
      await open(COOK, '', []);
      expect(words(root())).toContain('لا يوجد هدر مسجَّل.');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'kitchen/meals', component: MealWasteList }]), ...handOutProviders(COOK)] });
      http = TestBed.inject(HttpTestingController);
      harness = await RouterTestingHarness.create('/kitchen/meals');
      await settle();
      http.expectOne((r) => r.url === WASTE).flush(null, { status: 500, statusText: 'x' });
      await settle();
      expect(page.buttons()).toContain('إعادة المحاولة');
    });
  });

  describe('the window of one record', () => {
    it('a short delivery links to its hand-out only for who may open it', async () => {
      await open([...COOK, 'Kitchen.Production.View'], '?open=short');
      const window = page.byId('meal-waste-window');
      expect(words(window)).toContain('نقص عند التسليم');
      expect(words(window)).toContain('انسكبت حصة');
      expect(page.all('a[href*="/kitchen/meal-distributions/d1"]')).toHaveLength(1);
      expect(page.all('a[href*="/kitchen/lines/pl1"]')).toHaveLength(1);
      await open(COOK.filter((p) => p !== HAND_OUT_VIEW), '?open=short');
      expect(words(page.byId('meal-waste-window'))).toContain('نقص عند التسليم');
      expect(page.all('a[href*="/kitchen/meal-distributions/"], a[href*="/kitchen/lines/"]')).toEqual([]);
    });

    it('waste of the expiry job is the system\'s, and deleting is only for who may', async () => {
      await open(COOK, '?open=job');
      expect(words(page.byId('meal-waste-window'))).toContain('سجّلهالنظام');
      expect(page.buttons()).not.toContain('حذف');
      await open([...COOK, 'Kitchen.MealWaste.Delete'], '?open=job');
      expect(page.buttons()).toContain('حذف');
    });

    it('a record that is not there says so', async () => {
      await open(COOK, '?open=nothing');
      expect(words(page.byId('meal-waste-window'))).toContain('هذا الهدر غير موجود.');
    });
  });

  describe('«هدر جديد»', () => {
    /** The form open from its button, with the batches read. */
    async function start(): Promise<void> {
      await open(COOK);
      await page.press('هدر جديد');
      await flushBatches([mealBatch(), EXPIRED, mealBatch({ id: 'b3', remaining: 0, status: 'Depleted' })]);
    }
    const sent = () => http.expectOne({ method: 'POST', url: WASTE });

    it('asks for the batch, the servings and the reason, and sends them', async () => {
      await start();
      const offered = [...page.field('الدفعة').querySelectorAll('option')].map(words).filter((o) => o.includes('KMB'));
      expect(offered).toEqual(['أرز بالدجاج · KMB_000009 · بقي 7 · منتهية', 'عدس بالخضار · KMB_000062 · بقي 62']);
      await page.press('حفظ الهدر');
      expect(refused()).toBe('اختر الدفعة.');
      await page.type(page.field('الدفعة'), 'b1');
      await page.press('حفظ الهدر');
      expect(refused()).toBe('أدخل عدد الحصص، عددًا صحيحًا أكبر من صفر.');
      await page.type(page.field('عدد الحصص'), '4');
      await page.press('حفظ الهدر');
      expect(refused()).toBe('اختر السبب.');
      await page.type(page.field('السبب'), 'Spoiled');
      await page.press('حفظ الهدر');
      const request = sent();
      expect(request.request.body).toEqual({ mealBatchId: 'b1', quantity: 4, reason: 'Spoiled', notes: null, lineId: null });
      request.flush({ id: 'new' });
      await settle();
      http.expectOne((r) => r.method === 'GET' && r.url === WASTE).flush([mealWaste({ id: 'new', quantity: 4 })]);
      await settle();
      expect(page.byId('meal-waste-create')).toBeNull();
      expect(page.all('[data-row-id]').map((r) => r.getAttribute('data-row-id'))).toEqual(['new']);
    });

    it('refuses more than is left, before sending', async () => {
      await start();
      await page.type(page.field('الدفعة'), 'b1');
      await page.type(page.field('السبب'), 'Spoiled');
      await page.type(page.field('عدد الحصص'), '63');
      await page.press('حفظ الهدر');
      expect(refused()).toBe('بقي في الدفعة 62 حصة فقط.');
      http.expectNone({ method: 'POST', url: WASTE });
    });

    it('refused by the server, it says why, keeps what was typed and reads what is left again', async () => {
      await start();
      await page.type(page.field('الدفعة'), 'b1');
      await page.type(page.field('السبب'), 'Spoiled');
      await page.type(page.field('عدد الحصص'), '60');
      await page.press('حفظ الهدر');
      const why = refusal('MealWaste.InsufficientStock', 'كمية الإهلاك تتجاوز الكمية المتبقية الحالية في هذه الدفعة.');
      sent().flush(why.body, why.options);
      await settle();
      await flushBatches([mealBatch({ remaining: 10 }), EXPIRED]);
      expect(refused()).toBe('كمية الإهلاك تتجاوز الكمية المتبقية الحالية في هذه الدفعة.');
      expect(page.field('عدد الحصص').value).toBe('60');
      expect(words(page.byId('meal-waste-batch'))).toContain('بقي 10 حصة');
    });

    it('no answer: recording it again is safe, so this is said and the list is read again', async () => {
      await start();
      await page.type(page.field('الدفعة'), 'b1');
      await page.type(page.field('السبب'), 'Spoiled');
      await page.type(page.field('عدد الحصص'), '4');
      await page.press('حفظ الهدر');
      sent().flush(null, { status: 504, statusText: 'Gateway Timeout' });
      await settle();
      expect(refused()).toBe('انقطع الاتصال قبل وصول الرد. أعد المحاولة، ولن يتكرر الطلب.');
      http.expectOne((r) => r.method === 'GET' && r.url === WASTE);
      expect(page.field('عدد الحصص').value).toBe('4');
    });

    describe('its one-time number', () => {
      const fill = async (quantity = '4') => {
        await page.type(page.field('الدفعة'), 'b1');
        await page.type(page.field('السبب'), 'Spoiled');
        await page.type(page.field('عدد الحصص'), quantity);
      };
      /** Presses save; the request, with its number. */
      const save = async () => {
        await page.press('حفظ الهدر');
        const request = sent();
        return { request, number: request.request.headers.get('Idempotency-Key') };
      };
      const lose = async (request: ReturnType<typeof sent>, left: readonly MealBatchSummary[] = [mealBatch(), EXPIRED]) => {
        request.error(new ProgressEvent('error'));
        await settle();
        http.expectOne((r) => r.method === 'GET' && r.url === WASTE).flush([]);
        await flushBatches(left);
      };

      it('is kept after a lost answer and after a refusal, and is new after a success', async () => {
        await start();
        await fill();
        const first = await save();
        expect(first.number).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
        await lose(first.request);
        const second = await save();
        expect(second.request.request.body).toEqual(first.request.request.body);
        const why = refusal('MealWaste.InsufficientStock', 'لا يكفي.');
        second.request.flush(why.body, why.options);
        await settle();
        await flushBatches([mealBatch(), EXPIRED]);
        const third = await save();
        third.request.flush({ id: 'new' });
        await settle();
        expect([second.number, third.number]).toEqual([first.number, first.number]);
        await page.press('هدر جديد');
        await flushBatches([mealBatch(), EXPIRED]);
        await fill();
        expect((await save()).number).not.toBe(first.number);
      });

      it('the same press goes again even when the batch now has less left than was wasted', async () => {
        await start();
        await fill('62');
        const first = await save();
        await lose(first.request, [mealBatch({ remaining: 0, status: 'Depleted' }), EXPIRED]);
        const second = await save();
        expect([second.number, second.request.request.body]).toEqual([first.number, first.request.request.body]);
        second.request.flush({ id: 'new' });
        await settle();
        expect(page.byId('meal-waste-create')).toBeNull();
      });

      it('a number that was used: the server\'s words, the list read again, what was typed kept, and a new number for a new press', async () => {
        await start();
        await fill();
        const first = await save();
        const why = refusal('Kitchen.RequestAlreadySaved', 'حُفظ هذا الطلب من قبل، ولم يتكرر. راجع السجل، ثم أعد الطلب إذا أردت طلبًا جديدًا.');
        first.request.flush(why.body, why.options);
        await settle();
        http.expectOne((r) => r.method === 'GET' && r.url === WASTE).flush([mealWaste({ id: 'new', quantity: 4 })]);
        await flushBatches([mealBatch({ remaining: 58 }), EXPIRED]);
        expect([refused(), page.field('عدد الحصص').value]).toEqual(['حُفظ هذا الطلب من قبل، ولم يتكرر. راجع السجل، ثم أعد الطلب إذا أردت طلبًا جديدًا.', '4']);
        http.expectNone({ method: 'POST', url: WASTE });
        expect((await save()).number).not.toBe(first.number);
      });

      it('closed and opened again, the window has a new one', async () => {
        await start();
        await fill();
        const first = await save();
        await lose(first.request);
        await page.press('إلغاء');
        await page.press('تجاهل');
        await page.press('هدر جديد');
        await flushBatches([mealBatch(), EXPIRED]);
        await fill();
        expect((await save()).number).not.toBe(first.number);
      });
    });

    it('`?new=1&batch=…` opens it with the batch chosen, once', async () => {
      await open(COOK, '?new=1&batch=b1');
      await flushBatches([mealBatch(), EXPIRED]);
      expect(page.field('الدفعة').value).toBe('b1');
      expect(words(page.byId('meal-waste-batch'))).toContain('بقي 62 حصة');
      expect(url()).toBe('/kitchen/meals');
    });

    it('a batch with nothing left any more says so', async () => {
      await open(COOK, '?new=1&batch=b3');
      await flushBatches([mealBatch(), EXPIRED, mealBatch({ id: 'b3', remaining: 0, status: 'Depleted' })]);
      expect(words(page.byId('meal-waste-create'))).toContain('لم يبقَ شيء في الدفعة التي اخترتها.');
      await page.press('حفظ الهدر');
      expect(refused()).toBe('اختر الدفعة.');
    });

    it('`?new=1` opens nothing for who may not record waste', async () => {
      await open([VIEW], '?new=1');
      expect(page.all('[role="dialog"]')).toEqual([]);
    });

    it('who may record waste but not see the batches is told what is missing', async () => {
      await open([VIEW, CREATE], '?new=1');
      http.expectNone((r) => r.url === BATCHES);
      expect(words(page.byId('meal-waste-create'))).toContain('عرض مخزون المطبخ');
    });
  });
});
