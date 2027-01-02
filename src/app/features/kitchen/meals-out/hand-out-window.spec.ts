import { HttpTestingController } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MealDistributionSummary } from '@data/kitchen/models/kv2.model';
import { onDevice } from '@util/apple-device.fixture';
import { fileToSave } from '@util/file-to-save';
import { HandOutWindow } from './hand-out-window';
import { CANCEL, CONFIRM, COOK, handOut, handOutLine, handOutProviders, HAND_OUTS, HAND_OUT_ID, MANAGER, reader, refusal, screen, VIEW, words } from './hand-out.fixture';
import { MealDistributionPage } from './meal-distribution-page';

const ONE = `${HAND_OUTS}/${HAND_OUT_ID}`;
const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Handed out to two families, 10 and 5. */
const out = (over: Partial<MealDistributionSummary> = {}): MealDistributionSummary =>
  handOut({
    mode: 'Beneficiaries', recipientNote: null, status: 'Dispatched', dispatchedAtUtc: '2026-12-25T09:00:00Z',
    lines: [
      handOutLine({ id: 'a', familyId: 'f1', requested: 10, dispatched: 10, allocations: [{ batchId: 'b1', batchNumber: 'KMB_000062', qty: 10 }] }),
      handOutLine({ id: 'b', familyId: 'f2', requested: 5, dispatched: 5 }),
    ],
    ...over,
  });

describe('HandOutWindow', () => {
  let fixture: ComponentFixture<HandOutWindow>;
  let http: HttpTestingController;
  let changes: number;
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  const page = reader(root, settle);

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  /** The API answers the open record's read with `d`. */
  async function answer(d: MealDistributionSummary): Promise<void> {
    await settle();
    http.expectOne({ method: 'GET', url: ONE }).flush(d);
    await settle();
  }

  async function open(held: readonly string[], d: MealDistributionSummary, why: { id: string; text: string } | null = null): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...handOutProviders(held)] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(HandOutWindow);
    changes = 0;
    fixture.componentInstance.changed.subscribe(() => changes++);
    fixture.componentRef.setInput('handOutId', HAND_OUT_ID);
    fixture.componentRef.setInput('refusal', why);
    await answer(d);
  }

  const STEPS = ['صرف', 'تسليم', 'إلغاء الصرف'];
  const steps = (): string[] => page.buttons().filter((b) => STEPS.includes(b));

  const WAITING = [['صرف', 'إلغاء الصرف'], ['صرف'], [], ['إلغاء الصرف']];
  it.each([
    ['Draft', WAITING],
    ['Approved', WAITING],
    ['Dispatched', [['تسليم', 'إلغاء الصرف'], ['تسليم'], [], ['إلغاء الصرف']]],
    ['Delivered', [[], [], [], []]],
    ['Cancelled', [[], [], [], []]],
  ])('%s: offers its step to who may do it', async (status, offered) => {
    const seen: string[][] = [];
    for (const held of [MANAGER, COOK, [VIEW], [VIEW, CANCEL]]) {
      await open(held, out({ status }));
      seen.push(steps());
    }
    expect(seen).toEqual(offered);
  });

  it('a refused hand-out says why in the server\'s words, stays a draft, and is tried again on the same draft', async () => {
    await open(COOK, handOut());
    await page.press('صرف');
    const why = refusal('MealDistribution.InsufficientStock', 'الحصص المتاحة لا تكفي: عدس بالخضار.');
    http.expectOne({ method: 'POST', url: `${ONE}/dispatch` }).flush(why.body, why.options);
    await answer(handOut());
    expect(words(page.byId('hand-out-refused'))).toContain('الحصص المتاحة لا تكفي: عدس بالخضار.');
    expect(steps()).toEqual(['صرف']);

    await page.press('صرف');
    expect(page.byId('hand-out-refused')).toBeNull();
    http.expectOne({ method: 'POST', url: `${ONE}/dispatch` }).flush(null);
    await answer(out());
    expect(steps()).toEqual(['تسليم']);
    http.expectNone({ method: 'POST', url: HAND_OUTS });
    expect(changes).toBe(2);
  });

  it('opened after a refused «حفظ وصرف» it says the draft is kept and why, until the hand-out is no longer a draft', async () => {
    const why = { id: HAND_OUT_ID, text: 'الحصص المتاحة لا تكفي: عدس بالخضار.' };
    await open(COOK, handOut(), why);
    expect(words(page.byId('hand-out-refused'))).toBe('حُفظ الصرف مسودة، ولم تُصرف أي وجبة. الحصص المتاحة لا تكفي: عدس بالخضار.');
    await open(COOK, out(), why);
    expect(page.byId('hand-out-refused')).toBeNull();
    await open(COOK, handOut(), { ...why, id: 'another' });
    expect(page.byId('hand-out-refused')).toBeNull();
  });

  it('delivery is filled as handed out: one click sends it, with no reason asked', async () => {
    await open(COOK, out());
    expect([page.field('المسلَّم', 0).value, page.field('المسلَّم', 1).value]).toEqual(['10', '5']);
    expect(page.has('سبب النقص')).toBe(false);
    await page.press('تسليم');
    const sent = http.expectOne({ method: 'POST', url: `${ONE}/deliver` });
    expect(sent.request.body).toEqual({
      actualDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), receiverName: null,
      lines: [{ lineId: 'a', delivered: 10 }, { lineId: 'b', delivered: 5 }], shortfallReason: null,
    });
    sent.flush(null);
    await answer(out({ status: 'Delivered' }));
    expect(page.byId('hand-out-deliver')).toBeNull();
    expect(changes).toBe(1);
  });

  it('fewer delivered asks why, and says the difference becomes waste', async () => {
    await open(COOK, out());
    await page.type(page.field('اسم المستلم'), ' أحمد ');
    await page.type(page.field('المسلَّم', 1), '3');
    expect(words(page.byId('hand-out-deliver'))).toContain('الناقص 2 حصة يُسجَّل هدرًا.');
    await page.press('تسليم');
    http.expectNone(`${ONE}/deliver`);
    expect(words(page.byId('hand-out-deliver'))).toContain('اكتب سبب النقص.');
    await page.type(page.field('سبب النقص'), 'غياب');
    await page.press('تسليم');
    const sent = http.expectOne(`${ONE}/deliver`).request.body;
    expect([sent.receiverName, sent.lines[1], sent.shortfallReason]).toEqual(['أحمد', { lineId: 'b', delivered: 3 }, 'غياب']);
  });

  it('more than was handed out, or nothing typed, is refused in words', async () => {
    await open(COOK, out());
    for (const typed of ['6', '', '2.5']) {
      await page.type(page.field('المسلَّم', 1), typed);
      await page.press('تسليم');
      expect(words(root().querySelector('.refusal'))).toBe('المسلَّم في كل سطر عدد صحيح من صفر إلى المصروف.');
    }
    http.expectNone(`${ONE}/deliver`);
  });

  it('a refused delivery keeps what was typed', async () => {
    await open(COOK, out());
    await page.type(page.field('المسلَّم', 1), '4');
    await page.type(page.field('سبب النقص'), 'غياب');
    await page.press('تسليم');
    const why = refusal('MealDistribution.InvalidTransition', 'لا يمكن تنفيذ هذا الإجراء في الحالة الحالية.');
    http.expectOne(`${ONE}/deliver`).flush(why.body, why.options);
    await answer(out());
    expect(words(root())).toContain('لا يمكن تنفيذ هذا الإجراء في الحالة الحالية.');
    expect([page.field('المسلَّم', 1).value, page.field('سبب النقص').value]).toEqual(['4', 'غياب']);
  });

  const pickFile = async (): Promise<void> => {
    const input = root().querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'proof.png', { type: 'image/png' })] });
    input.dispatchEvent(new Event('change'));
    await settle();
  };

  it('the delivery proof is added after the hand-out, and what was typed of the delivery stays', async () => {
    await open(COOK, handOut());
    expect(root().querySelector('input[type="file"]')).toBeNull();
    await open(COOK, out());
    await page.type(page.field('المسلَّم', 1), '4');
    await pickFile();
    const put = http.expectOne({ method: 'PUT', url: `${ONE}/proof` });
    expect((put.request.body as FormData).get('file')).toBeInstanceOf(File);
    put.flush(null);
    await answer(out({ proofFileName: 'proof.png' }));
    expect(words(page.byId('hand-out-proof'))).toContain('proof.png');
    expect(page.field('المسلَّم', 1).value).toBe('4');
  });

  it('the proof is replaced and opened from the window, once delivered too', async () => {
    await open(COOK, out({ status: 'Delivered', proofFileName: 'old.png' }));
    expect(words(page.byId('hand-out-proof'))).toContain('استبدال');
    await pickFile();
    http.expectOne({ method: 'PUT', url: `${ONE}/proof` }).flush(null);
    await answer(out({ status: 'Delivered', proofFileName: 'proof.png' }));

    const tab = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as never);
    URL.createObjectURL = vi.fn(() => 'blob:proof');
    await page.press('فتح');
    http.expectOne({ method: 'GET', url: `${ONE}/proof` }).flush(new Blob(['x']));
    await settle();
    expect(tab.location.href).toBe('blob:proof');
  });

  it('in the app on the home screen of an iPhone, no tab is opened for the proof: the file waits for «حفظ الملف»', async () => {
    const phone = onDevice('iPhone', { fromHomeScreen: true });
    try {
      await open(COOK, out({ status: 'Delivered', proofFileName: 'proof.png' }));
      const tab = vi.spyOn(window, 'open').mockReturnValue(null);
      await page.press('فتح');
      http.expectOne({ method: 'GET', url: `${ONE}/proof` }).flush(new Blob(['x']));
      await settle();
      expect(tab).not.toHaveBeenCalled();
      expect(fileToSave()?.file.name).toBe('proof.png');
    } finally {
      fileToSave.set(null);
      phone.restore();
      vi.unstubAllGlobals();
    }
  });

  it('who may only look opens the proof, and has nothing to add it with', async () => {
    await open([VIEW], out({ proofFileName: 'proof.png' }));
    expect(page.buttons()).toContain('فتح');
    expect(root().querySelector('input[type="file"]')).toBeNull();
    expect(page.has('المسلَّم')).toBe(false);
  });

  it('cancelling after the hand-out says where the meals go, and needs a reason', async () => {
    await open(MANAGER, out());
    await page.press('إلغاء الصرف');
    const dialog = (): HTMLElement => page.byId('reason-window')!;
    expect(words(dialog())).toContain('تعود 15 حصة إلى دفعاتها، وما انتهت صلاحيته منها يُسجَّل هدرًا.');
    const confirm = page.all('button').filter((b) => words(b) === 'إلغاء الصرف').length - 1;
    await page.press('إلغاء الصرف', confirm);
    expect(words(dialog())).toContain('هذا الحقل مطلوب.');
    http.expectNone(`${ONE}/cancel`);
    await page.type(page.field('السبب'), 'تأجل الموعد');
    await page.press('إلغاء الصرف', confirm);
    const sent = http.expectOne({ method: 'POST', url: `${ONE}/cancel` });
    expect(sent.request.body).toEqual({ reason: 'تأجل الموعد' });
    sent.flush(null);
    await answer(out({ status: 'Cancelled', cancelReason: 'تأجل الموعد' }));
    expect(words(root())).toContain('تأجل الموعد');
  });

  it('cancelling a draft says that nothing was taken', async () => {
    await open(MANAGER, handOut());
    await page.press('إلغاء الصرف');
    expect(words(page.byId('reason-window'))).toContain('لم تُخصم أي وجبات بعد.');
  });

  it.each([
    ['Beneficiaries', { familyId: 'f1' }, 'سعاد علي'],
    ['Sponsor', { supplierId: 's1', supplierNameAr: 'أحمد سالم' }, 'أحمد سالم'],
    ['Bulk', {}, 'عدس بالخضار'],
  ])('%s: each total sits under its own title', async (mode, who, name) => {
    await open(COOK, handOut({ mode, status: 'Delivered', lines: [handOutLine({ ...who, requested: 30, dispatched: 20, delivered: 10 }), handOutLine({ ...who, requested: 3, dispatched: 2, delivered: 1 })] }));
    /** Column → text, each cell counted by the columns it covers. */
    const cells = (row: Element): string[] => [...row.children].flatMap((c) => [words(c), ...Array<string>((c as HTMLTableCellElement).colSpan - 1).fill('')]);
    const table = page.byId('hand-out-lines')!;
    const titles = cells(table.querySelector('thead tr')!);
    const totals = cells(table.querySelector('tfoot tr')!);
    expect(Object.fromEntries(titles.slice(1).map((t, i) => [t, totals[i + 1]]))).toEqual({ المطلوب: '33', المصروف: '22', المسلَّم: '11' });
    expect(totals).toHaveLength(titles.length);
    expect(cells(table.querySelector('tbody tr')!)[0]).toContain(name);
  });

  it.each([
    ['Beneficiaries', 'الأسرة'],
    ['Sponsor', 'الكفيل'],
    ['Bulk', 'الوجبة'],
  ])('%s: the rows are under «%s»', async (mode, title) => {
    await open(COOK, handOut({ mode, lines: [handOutLine({ familyId: 'f1', supplierId: 's1', supplierNameAr: 'أحمد سالم' })] }));
    expect(words(page.byId('hand-out-lines')!.querySelector('thead th'))).toBe(title);
  });

  it('names everything and shows no id; what was not handed out yet is «—»', async () => {
    await open(COOK, out());
    expect(words(root())).toContain('سعاد علي');
    expect(words(root())).toContain('KMB_000062');
    expect(words(root())).not.toMatch(GUID);
    await open(COOK, handOut());
    expect([...page.byId('hand-out-lines')!.querySelectorAll('tfoot th, tfoot td')].map(words)).toEqual(['الإجمالي', '10', '—', '—']);
  });

  it('a hand-out that is not there says so', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...handOutProviders(COOK)] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(HandOutWindow);
    fixture.componentRef.setInput('handOutId', HAND_OUT_ID);
    await settle();
    http.expectOne(ONE).flush({ title: 'MealDistribution.NotFound', status: 404 }, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(words(root())).toContain('هذا الصرف غير موجود.');
    expect(steps()).toEqual([]);
  });

  it('its page is the same content and steps, with the way back to the list', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'x/:id', component: MealDistributionPage }]), ...handOutProviders(MANAGER)] });
    const harness = await RouterTestingHarness.create(`/x/${HAND_OUT_ID}`);
    const el = harness.routeNativeElement!;
    harness.detectChanges();
    TestBed.inject(HttpTestingController).expectOne(ONE).flush(out());
    await new Promise((r) => setTimeout(r));
    harness.detectChanges();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(words(el.querySelector('h1'))).toBe('سعاد علي وأسرة أخرى');
    expect(el.querySelector('[data-testid="record-back"]')!.getAttribute('href')).toBe('/kitchen/meals?tab=distributions');
    expect(el.querySelector('[data-testid="hand-out-deliver"]')).not.toBeNull();
    expect([...el.querySelectorAll('button')].map(words)).toEqual(expect.arrayContaining(['تسليم', 'إلغاء الصرف']));
  });

  describe('an answer that comes after another hand-out was opened', () => {
    const OTHER = '0193a000-0000-7000-8000-000000000043';
    /** Another hand-out takes the window while the call runs. */
    async function moveOn(d: MealDistributionSummary): Promise<void> {
      fixture.componentRef.setInput('handOutId', OTHER);
      await settle();
      http.expectOne({ method: 'GET', url: `${HAND_OUTS}/${OTHER}` }).flush({ ...d, id: OTHER });
      await settle();
    }

    it('a refused «صرف» is not said on it, and it can be handed out meanwhile', async () => {
      await open(COOK, handOut());
      await page.press('صرف');
      const late = http.expectOne({ method: 'POST', url: `${ONE}/dispatch` });
      await moveOn(handOut());
      expect(page.all<HTMLButtonElement>('button').find((b) => words(b) === 'صرف')!.disabled).toBe(false);
      const why = refusal('MealDistribution.InsufficientStock', 'الحصص المتاحة لا تكفي.');
      late.flush(why.body, why.options);
      await settle();
      expect(words(root())).not.toContain('الحصص المتاحة لا تكفي.');
      expect(changes).toBe(1);
    });

    it('a refused delivery is not said on it, and what is typed there stays', async () => {
      await open(COOK, out());
      await page.press('تسليم');
      const late = http.expectOne({ method: 'POST', url: `${ONE}/deliver` });
      await moveOn(out());
      await page.type(page.field('اسم المستلم'), 'أحمد');
      const why = refusal('MealDistribution.InvalidTransition', 'لا يمكن تنفيذ هذا الإجراء.');
      late.flush(why.body, why.options);
      await settle();
      expect(words(root())).not.toContain('لا يمكن تنفيذ هذا الإجراء.');
      expect(page.field('اسم المستلم').value).toBe('أحمد');
    });

    it('a refused proof is not said on it, and a cancel that was being written goes with its own', async () => {
      await open(MANAGER, out());
      await pickFile();
      const late = http.expectOne({ method: 'PUT', url: `${ONE}/proof` });
      await moveOn(out());
      const why = refusal('File.Invalid', 'الملف غير مقبول.');
      late.flush(why.body, why.options);
      await settle();
      expect(words(root())).not.toContain('الملف غير مقبول.');

      await page.press('إلغاء الصرف');
      expect(page.byId('reason-window')).not.toBeNull();
      fixture.componentRef.setInput('handOutId', HAND_OUT_ID);
      await answer(out());
      expect(page.byId('reason-window')).toBeNull();
    });
  });

  it('«تسليم» needs the permission of the call, not of the page', async () => {
    await open([VIEW, CONFIRM], out());
    expect(steps()).toEqual(['تسليم']);
  });
});
