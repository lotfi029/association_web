import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MealDistributionSummary } from '@data/kitchen/models/kv2.model';
import { BATCHES, COOK, handOut, handOutLine, handOutProviders, HAND_OUTS, HAND_OUT_ID, MANAGER, mealBatch, reader, refusal, screen, VIEW, words } from './hand-out.fixture';
import { ToastBus } from '@util/toast-bus';
import { MealDistributionsList } from './meal-distributions-list';

const DRAFT = handOut({ id: HAND_OUT_ID, number: 'KMD_000001' });
const OUT = handOut({
  id: 'out', number: 'KMD_000002', mode: 'Beneficiaries', recipientNote: null, status: 'Dispatched',
  lines: [handOutLine({ familyId: 'f1', requested: 4, dispatched: 4 }), handOutLine({ familyId: 'f2', requested: 6, dispatched: 6 })],
});
const DONE = handOut({ id: 'done', number: 'KMD_000003', recipientNote: 'دار الأيتام', status: 'Delivered', lines: [handOutLine({ dispatched: 10, delivered: 9 })] });
const OFF = handOut({ id: 'off', number: 'KMD_000004', recipientNote: 'مدرسة النور', status: 'Cancelled' });

describe('MealDistributionsList: «الصرف»', () => {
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
  const list = async (rows: readonly MealDistributionSummary[]): Promise<void> => {
    await settle();
    http.expectOne((r) => r.method === 'GET' && r.url === HAND_OUTS).flush(rows);
    await settle();
  };
  /** The rows on screen: who, and the row's button. */
  const rows = (): string[][] => page.all('[data-row-id]').map((r) => [words(r.querySelector('strong')), words(r.querySelector('button'))]);

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(held: readonly string[], query = '', shown: readonly MealDistributionSummary[] = [DRAFT, OUT, DONE, OFF]): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'x', component: MealDistributionsList }]), ...handOutProviders(held)] });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create(`/x${query}`);
    await list(shown);
  }

  it('opens on what is not delivered yet; the rest is one press away', async () => {
    await open(COOK);
    expect(page.all('.ams-list__pick').map(words)).toEqual(['لم تُسلَّم 2', 'مسلَّمة 1', 'الكل 4']);
    expect(rows().map(([who]) => who)).toEqual(['مسجد الرحمة', 'سعاد علي وأسرة أخرى']);
    await page.press('الكل 4');
    expect(rows().map(([who]) => who)).toEqual(['مسجد الرحمة', 'سعاد علي وأسرة أخرى', 'دار الأيتام', 'مدرسة النور']);
  });

  it('each row has the one button of its step, for who may do it', async () => {
    await open(COOK);
    await page.press('الكل 4');
    expect(rows().map(([, button]) => button)).toEqual(['صرف', 'تسليم', '', '']);
    await open([VIEW]);
    await page.press('الكل 4');
    expect(rows().map(([, button]) => button)).toEqual(['', '', '', '']);
    expect(page.buttons()).not.toContain('صرف وجبات');
  });

  it('«صرف» on a row hands out at once', async () => {
    await open(COOK);
    await page.press('صرف');
    http.expectOne({ method: 'POST', url: `${HAND_OUTS}/${HAND_OUT_ID}/dispatch` }).flush(null);
    await list([{ ...DRAFT, status: 'Dispatched' }, OUT]);
    expect(rows().map(([, button]) => button)).toEqual(['تسليم', 'تسليم']);
    expect(url()).toBe('/x');
  });

  it('refused, the row opens its window, which says why', async () => {
    await open(COOK);
    await page.press('صرف');
    const why = refusal('MealDistribution.InsufficientStock', 'الحصص المتاحة لا تكفي: عدس بالخضار.');
    http.expectOne(`${HAND_OUTS}/${HAND_OUT_ID}/dispatch`).flush(why.body, why.options);
    await settle();
    expect(url()).toBe(`/x?open=${HAND_OUT_ID}`);
    http.expectOne(`${HAND_OUTS}/${HAND_OUT_ID}`).flush(DRAFT);
    await settle();
    expect(words(page.byId('hand-out-refused'))).toContain('الحصص المتاحة لا تكفي: عدس بالخضار.');
  });

  it('refused while another hand-out is open, that one stays open and nothing is said in it', async () => {
    await open(COOK, '?open=out');
    http.expectOne(`${HAND_OUTS}/out`).flush(OUT);
    await settle();
    await page.press('صرف');
    const why = refusal('MealDistribution.InsufficientStock', 'الحصص المتاحة لا تكفي: عدس بالخضار.');
    http.expectOne(`${HAND_OUTS}/${HAND_OUT_ID}/dispatch`).flush(why.body, why.options);
    await settle();
    expect(url()).toBe('/x?open=out');
    expect(words(root())).not.toContain('الحصص المتاحة لا تكفي');
    const [toast] = TestBed.inject(ToastBus).messages();
    expect(toast).toMatchObject({ kind: 'danger' });
    expect(toast.text).toContain('KMD_000001');
    expect(toast.text).toContain('الحصص المتاحة لا تكفي: عدس بالخضار.');
  });

  it('«تسليم» on a row opens its window at the delivery', async () => {
    await open(COOK);
    await page.press('تسليم');
    expect(url()).toBe('/x?open=out');
    http.expectOne(`${HAND_OUTS}/out`).flush(OUT);
    await settle();
    expect(page.byId('hand-out-deliver')).not.toBeNull();
  });

  it('a refused «حفظ وصرف» opens the draft it made, and «صرف» there makes no second one', async () => {
    await open(COOK, '', []);
    await page.press('صرف وجبات');
    http.match((r) => r.url === BATCHES).forEach((r) => r.flush([mealBatch()]));
    await settle();
    await page.press('عام');
    await page.type(page.field('المستلم'), 'مسجد الرحمة');
    await page.type(page.field('الوجبة'), 'm1');
    await page.type(page.field('الحصص'), '500');
    await page.press('حفظ وصرف');
    http.expectOne({ method: 'POST', url: HAND_OUTS }).flush({ id: HAND_OUT_ID });
    await settle();
    const why = refusal('MealDistribution.InsufficientStock', 'الحصص المتاحة لا تكفي: عدس بالخضار.');
    http.expectOne(`${HAND_OUTS}/${HAND_OUT_ID}/dispatch`).flush(why.body, why.options);
    await settle();
    http.expectOne({ method: 'GET', url: `${HAND_OUTS}/${HAND_OUT_ID}` }).flush(DRAFT);
    await list([DRAFT]);
    expect(url()).toBe(`/x?open=${HAND_OUT_ID}`);
    expect(page.byId('hand-out-create')).toBeNull();
    expect(words(page.byId('hand-out-refused'))).toBe('حُفظ الصرف مسودة، ولم تُصرف أي وجبة. الحصص المتاحة لا تكفي: عدس بالخضار.');

    const inWindow = page.all('button').filter((b) => words(b) === 'صرف').length - 1;
    await page.press('صرف', inWindow);
    http.expectOne(`${HAND_OUTS}/${HAND_OUT_ID}/dispatch`).flush(null);
    http.expectNone({ method: 'POST', url: HAND_OUTS });
  });

  it('a saved draft closes the window and shows in the list', async () => {
    await open(COOK, '?new=1', []);
    await page.press('عام');
    await page.type(page.field('المستلم'), 'مسجد الرحمة');
    await page.type(page.field('الوجبة'), 'm1');
    await page.type(page.field('الحصص'), '5');
    await page.press('حفظ مسودة');
    http.expectOne({ method: 'POST', url: HAND_OUTS }).flush({ id: HAND_OUT_ID });
    await list([DRAFT]);
    expect(rows()).toEqual([['مسجد الرحمة', 'صرف']]);
    expect(page.all('[role="dialog"]')).toEqual([]);
  });

  it('no answer to a new hand-out: it may have been made, so this is said and the list is read again', async () => {
    await open(COOK, '?new=1', []);
    await page.press('عام');
    await page.type(page.field('المستلم'), 'مسجد الرحمة');
    await page.type(page.field('الوجبة'), 'm1');
    await page.type(page.field('الحصص'), '5');
    await page.press('حفظ وصرف');
    http.expectOne({ method: 'POST', url: HAND_OUTS }).error(new ProgressEvent('error'));
    await list([DRAFT]);
    http.expectNone((r) => r.url.endsWith('/dispatch'));
    expect(words(page.all('[role="dialog"] [role="alert"]')[0])).toBe('انقطع الاتصال قبل وصول الرد، وقد يكون الصرف أُنشئ. راجع قائمة الصرف قبل المحاولة مرة أخرى.');
    expect(page.field('الحصص').value).toBe('5');
  });

  it('`?new=1&meal=…&batch=…` opens a new hand-out with them chosen, once', async () => {
    await open(MANAGER, '?new=1&meal=m1&batch=b1');
    http.match((r) => r.url === BATCHES).forEach((r) => r.flush([mealBatch()]));
    await settle();
    expect([page.field('الوجبة').value, page.field('الحصص').value]).toEqual(['m1', '62']);
    expect(words(page.byId('hand-out-from-batch'))).toContain('KMB_000062');
    expect(url()).toBe('/x');
  });

  it('`?new=1` opens nothing for who may not create', async () => {
    await open([VIEW], '?new=1&meal=m1');
    expect(page.all('[role="dialog"]')).toEqual([]);
  });

  it('«تصفية» narrows by kind, at the API', async () => {
    await open(COOK);
    await page.press('تصفية');
    await page.type(page.field('النوع'), 'Sponsor');
    const read = http.expectOne((r) => r.method === 'GET' && r.url === HAND_OUTS);
    expect(read.request.params.get('mode')).toBe('Sponsor');
  });

  it('finds a hand-out by its number or its receiver', async () => {
    await open(COOK);
    await page.press('الكل 4');
    const search = root().querySelector<HTMLInputElement>('input[type="search"]')!;
    await page.type(search, 'النور');
    expect(rows().map(([who]) => who)).toEqual(['مدرسة النور']);
    await page.type(search, 'kmd_000003');
    expect(rows().map(([who]) => who)).toEqual(['دار الأيتام']);
  });

  it('says so when nothing waits, and when the read failed', async () => {
    await open(COOK, '', [DONE]);
    expect(words(root())).toContain('لا يوجد صرف ينتظر.');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'x', component: MealDistributionsList }]), ...handOutProviders(COOK)] });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create('/x');
    await settle();
    http.expectOne((r) => r.url === HAND_OUTS).flush(null, { status: 500, statusText: 'x' });
    await settle();
    expect(page.buttons()).toContain('إعادة المحاولة');
  });

  it('on a phone each row is a card with its button', async () => {
    screen(true);
    await open(COOK);
    expect(page.all('table')).toEqual([]);
    expect(rows()).toEqual([['مسجد الرحمة', 'صرف'], ['سعاد علي وأسرة أخرى', 'تسليم']]);
  });
});
