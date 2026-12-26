import { HttpTestingController } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HandOutCreate, type HandOutPreset, type HandOutSaved } from './hand-out-create';
import { BATCHES, CONFIRM, COOK, CREATE, HAND_OUTS, HAND_OUT_ID, handOutProviders, MANAGER, mealBatch, reader, refusal, screen, VIEW, words } from './hand-out.fixture';

const FAMILIES = '/api/kitchen/lookups/beneficiaries';

describe('HandOutCreate: a new hand-out', () => {
  let fixture: ComponentFixture<HandOutCreate>;
  let http: HttpTestingController;
  let said: HandOutSaved[];
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  const page = reader(root, settle);
  const mode = (label: string): Promise<void> => page.press(label);
  const pickFamily = (nth: number, id: string, fullNameAr: string): Promise<void> =>
    page.choose('الأسرة', nth, () => http.expectOne((r) => r.url === FAMILIES).flush([{ id, number: 'BEN_000007', fullNameAr, isActive: true }]));

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(held: readonly string[], preset: HandOutPreset = {}, batches = [mealBatch()]): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...handOutProviders(held)] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(HandOutCreate);
    said = [];
    fixture.componentInstance.saved.subscribe((s) => said.push(s));
    fixture.componentInstance.start(preset);
    await settle();
    for (const r of http.match((q) => q.url === BATCHES)) r.flush(batches);
    await settle();
  }

  /** A general hand-out, ready to be saved. */
  async function general(quantity = '20'): Promise<void> {
    await mode('عام');
    await page.type(page.field('المستلم'), 'مسجد الرحمة');
    await page.type(page.field('الوجبة'), 'm1');
    await page.type(page.field('الحصص'), quantity);
  }

  it('families are one per row, and nothing there takes a written receiver', async () => {
    await open(COOK);
    expect(page.has('الأسرة')).toBe(true);
    expect(page.has('المستلم')).toBe(false);
    await page.press('إضافة سطر');
    await pickFamily(0, 'f1', 'سعاد علي');
    await pickFamily(0, 'f2', 'منى حسن'); // the first row shows its choice now, so the only search left is the second's
    for (const nth of [0, 1]) {
      await page.type(page.field('الوجبة', nth), 'm1');
      await page.type(page.field('الحصص', nth), String(nth + 4));
    }
    await page.press('حفظ مسودة');
    const sent = http.expectOne({ method: 'POST', url: HAND_OUTS }).request.body;
    expect(sent.mode).toBe('Beneficiaries');
    expect(sent.lines.map((l: { familyId: string; supplierId: null; quantity: number }) => [l.familyId, l.supplierId, l.quantity])).toEqual([['f1', null, 4], ['f2', null, 5]]);
  });

  it('sponsors are one per row, and nothing there takes a written receiver', async () => {
    await open(COOK);
    await mode('كفلاء ومتبرعون');
    expect(page.has('الأسرة')).toBe(false);
    expect(page.has('المستلم')).toBe(false);
    await page.press('حفظ مسودة');
    expect(words(root().querySelector('[role="alert"]'))).toBe('اختر الكفيل في كل سطر.');
    await page.choose('الكفيل', 0);
    expect(words(root())).toContain('أحمد سالم');
    await page.type(page.field('الوجبة'), 'm1');
    await page.type(page.field('الحصص'), '6');
    await page.press('حفظ مسودة');
    const sent = http.expectOne({ method: 'POST', url: HAND_OUTS }).request.body;
    expect([sent.mode, sent.lines[0].supplierId, sent.lines[0].familyId]).toEqual(['Sponsor', 's1', null]);
  });

  it('only «عام» takes a written receiver, and it needs one', async () => {
    await open(COOK);
    await general();
    await page.type(page.field('المستلم'), ' ');
    await page.press('حفظ مسودة');
    expect(words(root().querySelector('[role="alert"]'))).toBe('اكتب المستلم.');
    http.expectNone({ method: 'POST', url: HAND_OUTS });
    await page.type(page.field('المستلم'), 'مسجد الرحمة');
    await page.press('حفظ مسودة');
    const sent = http.expectOne({ method: 'POST', url: HAND_OUTS }).request.body;
    expect([sent.mode, sent.recipientNote, sent.lines[0].familyId, sent.lines[0].supplierId]).toEqual(['Bulk', 'مسجد الرحمة', null, null]);
  });

  it('a receiver written under «عام» is not sent with families', async () => {
    await open(COOK);
    await general();
    await mode('مستفيدون');
    await pickFamily(0, 'f1', 'سعاد علي');
    await page.press('حفظ مسودة');
    expect(http.expectOne({ method: 'POST', url: HAND_OUTS }).request.body.recipientNote).toBeNull();
  });

  it('«حفظ وصرف» shows only with both permissions; otherwise there is only «حفظ مسودة»', async () => {
    await open([VIEW, CREATE, CONFIRM]);
    expect(page.buttons()).toEqual(expect.arrayContaining(['حفظ وصرف', 'حفظ مسودة']));
    TestBed.resetTestingModule();
    await open([VIEW, CREATE]);
    expect(page.buttons()).toContain('حفظ مسودة');
    expect(page.buttons()).not.toContain('حفظ وصرف');
  });

  it('«حفظ وصرف» saves, then hands out what it saved', async () => {
    await open(COOK);
    await general();
    await page.press('حفظ وصرف');
    http.expectNone(`${HAND_OUTS}/${HAND_OUT_ID}/dispatch`);
    http.expectOne({ method: 'POST', url: HAND_OUTS }).flush({ id: HAND_OUT_ID });
    await settle();
    expect(said).toEqual([]);
    http.expectOne({ method: 'POST', url: `${HAND_OUTS}/${HAND_OUT_ID}/dispatch` }).flush(null);
    await settle();
    expect(said).toEqual([{ id: HAND_OUT_ID, handedOut: true, refusal: null }]);
    expect(root().querySelector('[role="dialog"]')).toBeNull();
  });

  it('a refused hand-out keeps the draft and passes on the server\'s words; nothing is saved twice', async () => {
    await open(COOK);
    await general('500');
    await page.press('حفظ وصرف');
    http.expectOne({ method: 'POST', url: HAND_OUTS }).flush({ id: HAND_OUT_ID });
    await settle();
    const why = refusal('MealDistribution.InsufficientStock', 'الحصص المتاحة لا تكفي: عدس بالخضار.');
    http.expectOne(`${HAND_OUTS}/${HAND_OUT_ID}/dispatch`).flush(why.body, why.options);
    await settle();
    expect(said).toEqual([{ id: HAND_OUT_ID, handedOut: false, refusal: 'الحصص المتاحة لا تكفي: عدس بالخضار.' }]);
    // The window with the save buttons is gone, so there is no way to a second draft of it.
    expect(root().querySelector('[role="dialog"]')).toBeNull();
  });

  it('saved, with no answer to the hand-out: it may have been handed out, and this is said', async () => {
    await open(COOK);
    await general();
    await page.press('حفظ وصرف');
    http.expectOne({ method: 'POST', url: HAND_OUTS }).flush({ id: HAND_OUT_ID });
    await settle();
    http.expectOne(`${HAND_OUTS}/${HAND_OUT_ID}/dispatch`).error(new ProgressEvent('error'));
    await settle();
    expect(said).toEqual([{ id: HAND_OUT_ID, handedOut: false, refusal: 'انقطع الاتصال قبل وصول الرد، وقد يكون الصرف تم. راجع حالته قبل المحاولة مرة أخرى.' }]);
  });

  it('a refused save hands out nothing, and keeps what was typed', async () => {
    await open(COOK);
    await general();
    await page.press('حفظ وصرف');
    const why = refusal('MealDistribution.MealNotFound', 'الوجبة غير موجودة.');
    http.expectOne({ method: 'POST', url: HAND_OUTS }).flush(why.body, why.options);
    await settle();
    http.expectNone((r) => r.url.endsWith('/dispatch'));
    expect(said).toEqual([]);
    expect(words(root().querySelector('[role="alert"]'))).toBe('الوجبة غير موجودة.');
    expect(page.field('الحصص').value).toBe('20');
  });

  it('opened from a batch it has the meal and what is left; only who may choose the batch sends it', async () => {
    await open(MANAGER, { mealId: 'm1', batchId: 'b1' });
    expect([page.field('الوجبة').value, page.field('الحصص').value]).toEqual(['m1', '62']);
    expect(words(page.byId('hand-out-from-batch'))).toContain('KMB_000062');
    await mode('عام');
    await page.type(page.field('المستلم'), 'مسجد الرحمة');
    await page.press('حفظ مسودة');
    expect(http.expectOne({ method: 'POST', url: HAND_OUTS }).request.body.lines[0].overrideBatchId).toBe('b1');

    TestBed.resetTestingModule();
    await open(COOK, { mealId: 'm1', batchId: 'b1' });
    expect([page.field('الوجبة').value, page.field('الحصص').value]).toEqual(['m1', '62']);
    expect(page.byId('hand-out-from-batch')).toBeNull();
    await mode('عام');
    await page.type(page.field('المستلم'), 'مسجد الرحمة');
    await page.press('حفظ مسودة');
    expect(http.expectOne({ method: 'POST', url: HAND_OUTS }).request.body.lines[0].overrideBatchId).toBeNull();
  });

  it('opened with a meal only, it chooses the meal and leaves the servings to the user', async () => {
    await open(COOK, { mealId: 'm2' });
    expect([page.field('الوجبة').value, page.field('الحصص').value]).toEqual(['m2', '']);
  });

  it('another meal in the row lets go of the batch', async () => {
    await open(MANAGER, { mealId: 'm1', batchId: 'b1' });
    await page.type(page.field('الوجبة'), 'm2');
    expect(page.byId('hand-out-from-batch')).toBeNull();
  });

  it('never reads the batches for who may not', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...handOutProviders([VIEW, CREATE])] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(HandOutCreate);
    fixture.componentInstance.start({ mealId: 'm1', batchId: 'b1' });
    await settle();
    http.expectNone((r) => r.url === BATCHES);
  });

  it('asks before what was typed is thrown away', async () => {
    await open(COOK);
    await page.type(page.field('الحصص'), '7');
    await page.press('إلغاء');
    expect(words(root().querySelector('[data-testid="dialog-discard"]'))).toContain('تجاهل التغييرات؟');
  });
});
