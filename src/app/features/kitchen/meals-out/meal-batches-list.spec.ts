import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MealBatchSummary } from '@data/kitchen/models/kv2.model';
import { BATCHES, COOK, CREATE, handOutProviders, mealBatch, reader, screen, words } from './hand-out.fixture';
import { MealBatchesList } from './meal-batches-list';

const LATER = mealBatch({ id: 'later', number: 'KMB_000003', mealNameAr: 'أرز بالدجاج', mealId: 'm2', useByUtc: '2026-12-28T08:00:00Z', hoursLeft: 68, remaining: 40, produced: 50, distributed: 10 });
const SOON = mealBatch({ id: 'soon', number: 'KMB_000002', useByUtc: '2026-12-26T08:00:00Z', hoursLeft: 20 });
const EXPIRED = mealBatch({ id: 'expired', number: 'KMB_000001', mealId: 'm3', mealNameAr: 'فول', useByUtc: '2026-12-20T08:00:00Z', hoursLeft: 0, status: 'Expired', remaining: 5 });
const GONE = mealBatch({ id: 'gone', number: 'KMB_000004', mealId: 'm4', mealNameAr: 'كشري', useByUtc: '2026-12-22T08:00:00Z', hoursLeft: 0, status: 'Depleted', remaining: 0, distributed: 60, inWarehouse: 40 });

describe('MealBatchesList: «الوجبات الجاهزة»', () => {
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
  const rows = (): string[][] => page.all('[data-row-id]').map((r) => [words(r.querySelector('strong')), words(r.querySelector('button'))]);
  const names = (): string[] => rows().map(([meal]) => meal);

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(held: readonly string[], shown: readonly MealBatchSummary[] = [GONE, EXPIRED, LATER, SOON], query = ''): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'kitchen/meals', component: MealBatchesList }]), ...handOutProviders(held)] });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create(`/kitchen/meals${query}`);
    await settle();
    http.expectOne((r) => r.url === BATCHES).flush(shown);
    await settle();
  }

  it('opens on what can be handed out, the batch that expires soonest first', async () => {
    await open(COOK);
    expect(page.all('.ams-list__pick').map(words)).toEqual(['متاحة 2', 'تنتهي قريبًا 1', 'الكل 4']);
    expect(names()).toEqual(['عدس بالخضار', 'أرز بالدجاج']);
    await page.press('تنتهي قريبًا 1');
    expect(names()).toEqual(['عدس بالخضار']);
  });

  it('what is near its end is the API\'s to say, by the hours of the kitchen\'s setting', async () => {
    await open(COOK, [{ ...LATER, isNearExpiry: true }, { ...SOON, isNearExpiry: false }], '?list=soon');
    expect(names()).toEqual(['أرز بالدجاج']);
  });

  it('an address may open it on what expires soon', async () => {
    await open(COOK, undefined, '?tab=batches&list=soon');
    expect(page.byId('ready-soon')!.getAttribute('aria-pressed')).toBe('true');
    expect(names()).toEqual(['عدس بالخضار']);
    await page.press('متاحة 2');
    expect(url()).toBe('/kitchen/meals?tab=batches');
    expect(names()).toHaveLength(2);
  });

  it('«الكل» keeps what can be handed out on top, then the newest of the rest', async () => {
    await open(COOK);
    await page.press('الكل 4');
    expect(names()).toEqual(['عدس بالخضار', 'أرز بالدجاج', 'كشري', 'فول']);
  });

  it('a row says what is left, handed out, wasted and moved to a warehouse', async () => {
    await open(COOK, [GONE, { ...SOON, wasted: 4 }]);
    const ready = page.all('[data-row-id]')[0];
    expect([...ready.querySelectorAll('td')].slice(2, 5).map(words)).toEqual(['62 من 100', '38', '4']);
    await page.press('الكل 2');
    expect(words(page.all('[data-row-id]')[1])).toContain('40 في المخازن');
  });

  it('«صرف» is on a batch with something to hand out, for who may write a hand-out, and names the meal and the batch', async () => {
    await open(COOK);
    await page.press('الكل 4');
    expect(rows().map(([, button]) => button)).toEqual(['صرف', 'صرف', '', '']);
    await page.press('صرف');
    expect(url()).toBe('/kitchen/meals?tab=distributions&new=1&meal=m1&batch=soon');
  });

  it('who may not write a hand-out has no «صرف»', async () => {
    await open(COOK.filter((p) => p !== CREATE));
    expect(rows().map(([, button]) => button)).toEqual(['', '']);
    expect(page.buttons()).not.toContain('صرف وجبات');
  });

  it('nor has who may not open the hand-outs', async () => {
    await open(COOK.filter((p) => p !== 'Kitchen.MealDistributions.View'));
    expect(rows().map(([, button]) => button)).toEqual(['', '']);
    expect(page.buttons()).not.toContain('صرف وجبات');
  });

  it('«تصفية» narrows by meal and by hours, at the API', async () => {
    await open(COOK);
    await page.press('تصفية');
    await page.type(page.field('الوجبة'), 'm2');
    let read = http.expectOne((r) => r.url === BATCHES);
    expect(read.request.params.get('mealId')).toBe('m2');
    read.flush([LATER]);
    await settle();
    await page.type(page.field('تنتهي'), '48');
    read = http.expectOne((r) => r.url === BATCHES);
    expect(read.request.params.get('expiringWithinHours')).toBe('48');
    expect(page.all('option').map(words)).toContain('عدس بالخضار');
  });

  it('finds a batch by its number, its meal or its line', async () => {
    await open(COOK, [SOON, { ...LATER, lineNameAr: 'غداء الجمعة' }]);
    const search = root().querySelector<HTMLInputElement>('input[type="search"]')!;
    await page.type(search, 'kmb_000002');
    expect(names()).toEqual(['عدس بالخضار']);
    await page.type(search, 'الجمعة');
    expect(names()).toEqual(['أرز بالدجاج']);
  });

  it('a row opens its window', async () => {
    await open(COOK);
    page.all<HTMLElement>('[data-row-id]')[0].click();
    await settle();
    expect(url()).toBe('/kitchen/meals?open=soon');
    http.expectOne(`${BATCHES}/soon`).flush(SOON);
    await settle();
    expect(page.byId('meal-batch-window')).not.toBeNull();
  });

  it('says so when nothing is ready, and when the read failed', async () => {
    await open(COOK, [GONE]);
    expect(words(root())).toContain('لا توجد وجبات جاهزة للصرف.');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'kitchen/meals', component: MealBatchesList }]), ...handOutProviders(COOK)] });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create('/kitchen/meals');
    await settle();
    http.expectOne((r) => r.url === BATCHES).flush(null, { status: 500, statusText: 'x' });
    await settle();
    expect(page.buttons()).toContain('إعادة المحاولة');
  });

  it('on a phone each batch is a card with its button', async () => {
    screen(true);
    await open(COOK);
    expect(page.all('table')).toEqual([]);
    expect(rows()).toEqual([['عدس بالخضار', 'صرف'], ['أرز بالدجاج', 'صرف']]);
  });
});
