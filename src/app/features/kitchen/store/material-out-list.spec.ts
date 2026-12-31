import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { KitchenReturnSummary, MaterialWriteOffSummary } from '@data/kitchen/models/kv2.model';
import { reader, refusal, screen, words } from '../meals-out/hand-out.fixture';
import { CONFIRMS, COOK, idAt, item, MANAGER, materialReturn, outProviders, RETURNS, SEES_LINES, SEES_RETURNS, SEES_WRITE_OFFS, WRITE_OFFS, writeOff } from './material-out.fixture';
import { ToastBus } from '@util/toast-bus';
import { MaterialOutList } from './material-out-list';

const DRAFT = writeOff({ id: idAt('2026-12-24T09:00:00Z', 1), number: 'KMW_000009' });
const DONE = writeOff({
  id: idAt('2026-12-22T09:00:00Z', 2), number: 'KMW_000008', reason: 'Expired', status: 'Confirmed', confirmedAtUtc: '2026-12-22T10:00:00Z', saDocumentNumber: 'SA_000005',
  lineId: 'pl1', lineNumber: 'KPO_000140', notes: 'كيس مفتوح', lines: [item({ value: 30 }), item({ itemId: 'i3', itemNameAr: 'أرز', qty: 1 })],
});
const OFF = writeOff({ id: idAt('2026-12-19T09:00:00Z', 3), number: 'KMW_000006', status: 'Cancelled' });
const BACK = materialReturn({ id: idAt('2026-12-23T09:00:00Z', 4), number: 'KRT_000004' });

describe('MaterialOutList: «الصادر»', () => {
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
  const numbers = (): (string | null)[] => page.all('[data-row-id]').map((r) => r.getAttribute('data-row-id')).map((id) => [DRAFT, DONE, OFF, BACK].find((x) => x.id === id)?.number ?? id);
  const lists = (): string[] => page.all('[data-testid^="ready-"]').map(words);
  const reads = (path: string) => http.match((r) => r.method === 'GET' && r.url === path);

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  async function start(held: readonly string[], query = ''): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'kitchen/supply', component: MaterialOutList }]), ...outProviders(held)] });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create(`/kitchen/supply?tab=returns${query}`);
    await settle();
  }
  async function open(held: readonly string[], query = '', returns: readonly KitchenReturnSummary[] = [BACK], writeOffs: readonly MaterialWriteOffSummary[] = [DRAFT, DONE, OFF]): Promise<void> {
    await start(held, query);
    reads(RETURNS).forEach((r) => r.flush(returns));
    reads(WRITE_OFFS).forEach((r) => r.flush(writeOffs));
    await settle();
  }

  describe('the list', () => {
    it('joins both reads, newest first, with the kind as a column', async () => {
      await open(COOK);
      expect(numbers()).toEqual(['KMW_000009', 'KRT_000004', 'KMW_000008', 'KMW_000006']);
      const cells = page.all('[data-row-id]').map((r) => [...r.querySelectorAll('td')].slice(1, 5).map(words));
      expect(cells[0]).toEqual(['طماطمKMW_000009', 'إتلاف', '2.5', 'فاسد']);
      expect(cells[1]).toEqual(['بصلKRT_000004', 'مرتجعإلى المخزن الرئيسي', '4', 'زائد عن الحاجة']);
      expect(cells[2]).toEqual(['بصل وصنف آخرKMW_000008', 'إتلاف', 'صنفان', 'منتهي الصلاحية']);
    });

    it('has a ready list for each kind and for what waits, with counts', async () => {
      await open(COOK);
      expect(lists()).toEqual(['الكل 4', 'مرتجع 1', 'إتلاف 3', 'تنتظر التأكيد 1']);
      await page.press('مرتجع 1');
      expect(numbers()).toEqual(['KRT_000004']);
      await page.press('تنتظر التأكيد 1');
      expect(numbers()).toEqual(['KMW_000009']);
      expect(url()).toContain('part=waiting');
      await page.press('الكل 4');
      expect(numbers()).toHaveLength(4);
      expect(url()).toBe('/kitchen/supply?tab=returns');
    });

    it('opens on the kind an old address names', async () => {
      await open(COOK, '&part=write-offs');
      expect(numbers()).toEqual(['KMW_000009', 'KMW_000008', 'KMW_000006']);
      await open(COOK, '&part=returns');
      expect(numbers()).toEqual(['KRT_000004']);
    });

    it('who may see one kind sees that one, and the other is never asked for', async () => {
      await start([SEES_RETURNS], '&part=write-offs');
      expect(reads(WRITE_OFFS)).toEqual([]);
      reads(RETURNS).forEach((r) => r.flush([BACK]));
      await settle();
      expect(numbers()).toEqual(['KRT_000004']);
      expect(lists()).toEqual([]);

      await start([SEES_WRITE_OFFS], '&part=returns');
      expect(reads(RETURNS)).toEqual([]);
      reads(WRITE_OFFS).forEach((r) => r.flush([DRAFT, DONE]));
      await settle();
      expect(numbers()).toEqual(['KMW_000009', 'KMW_000008']);
      expect(lists()).toEqual(['الكل 2', 'تنتظر التأكيد 1']);
    });

    it('is found by item, number, stock document or warehouse, and filtered by status', async () => {
      await open(COOK);
      const search = root().querySelector<HTMLInputElement>('input[type="search"]')!;
      for (const [text, found] of [['ارز', ['KMW_000008']], ['KRT_000004', ['KRT_000004']], ['SA_000005', ['KMW_000008']], ['الرئيسي', ['KRT_000004']]] as const) {
        await page.type(search, text);
        expect(numbers(), text).toEqual(found);
      }
      await page.type(search, 'لا شيء');
      expect(words(root())).toContain('لا يوجد صادر بهذا البحث.');
      await page.type(search, '');
      await page.press('تصفية');
      await page.type(page.field('الحالة'), 'Cancelled');
      expect(numbers()).toEqual(['KMW_000006']);
    });

    it('says so when nothing left the store, and when a read failed, both read again', async () => {
      await open(COOK, '', [], []);
      expect(words(root())).toContain('لم يخرج شيء من المخزن بعد.');
      await start(COOK);
      reads(RETURNS).forEach((r) => r.flush([BACK]));
      reads(WRITE_OFFS).forEach((r) => r.flush(null, { status: 500, statusText: 'x' }));
      await settle();
      expect(numbers()).toEqual([]);
      await page.press('إعادة المحاولة');
      reads(RETURNS).forEach((r) => r.flush([BACK]));
      reads(WRITE_OFFS).forEach((r) => r.flush([DRAFT]));
      await settle();
      expect(numbers()).toEqual(['KMW_000009', 'KRT_000004']);
    });

    it('says that older records are left out when a read is full', async () => {
      await open(COOK, '', [BACK], Array.from({ length: 500 }, (_, i) => writeOff({ id: `w${i}` })));
      expect(words(root())).toContain('آخر 500');
      await open(COOK);
      expect(words(root())).not.toContain('آخر 500');
    });

    it('on a phone each record is a card with its button', async () => {
      screen(true);
      await open(MANAGER);
      expect(page.all('table')).toEqual([]);
      expect(page.all('[data-row-id]')).toHaveLength(4);
      expect(page.buttons().filter((b) => b === 'تأكيد')).toHaveLength(1);
    });
  });

  describe('confirming a write-off', () => {
    const confirmation = (w = DRAFT) => http.expectOne({ method: 'POST', url: `${WRITE_OFFS}/${w.id}/confirm` });

    const sent = () => http.match({ method: 'POST', url: `${WRITE_OFFS}/${DRAFT.id}/confirm` });
    const ASKED = 'تأكيد: إتلاف صنف واحد';
    const main = (): HTMLButtonElement => page.byId('material-out-confirm')!.querySelector('button')!;
    const steps = (): string[] => page.all('.foot ams-button button').map(words);

    it('from its window: the first press sends nothing and says what will happen, the second sends', async () => {
      await open(MANAGER, `&open=${DRAFT.id}`);
      expect(steps()).toEqual(['تأكيد الإتلاف', 'إلغاء المسودة', 'حذف']);
      const button = main();
      button.focus();
      await page.press('تأكيد الإتلاف');
      expect(sent()).toEqual([]);
      expect(steps()).toEqual([ASKED, 'تراجع']);
      expect(words(page.byId('material-out-window')!.querySelector('[aria-live="polite"]'))).toBe('راجع ثم أكّد يخرج صنف واحد من مخزن المطبخ بمجرد التأكيد.');
      expect(page.all('[role="dialog"]')).toHaveLength(1);
      // The same button all along, so the focus never leaves it.
      expect(main()).toBe(button);
      expect(document.activeElement).toBe(button);

      await page.press(ASKED);
      expect(page.all<HTMLButtonElement>('.foot button').every((b) => b.disabled)).toBe(true);
      confirmation().flush({});
      await settle();
      reads(WRITE_OFFS).forEach((r) => r.flush([{ ...DRAFT, status: 'Confirmed' }]));
      await settle();
      expect(words(page.byId('material-out-window'))).toContain('طماطم');
      expect(steps()).toEqual(['حذف']);
    });

    it('a write-off of a line leaves the line\'s own store, and its items are counted', async () => {
      const ofLine = writeOff({ ...DRAFT, lineId: 'pl1', lineNumber: 'KPO_000140', lines: [item(), item({ itemId: 'i3', itemNameAr: 'أرز', qty: 1 })] });
      await open(MANAGER, `&open=${DRAFT.id}`, [], [ofLine]);
      await page.press('تأكيد الإتلاف');
      expect(steps()[0]).toBe('تأكيد: إتلاف صنفين');
      expect(words(page.byId('material-out-window'))).toContain('يخرج صنفان من مخزن البند بمجرد التأكيد.');
    });

    it('a double press, or a key held down, asks and does not confirm', async () => {
      await open(MANAGER, `&open=${DRAFT.id}`);
      for (const detail of [1, 2]) {
        main().dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
        await settle();
      }
      expect(steps()[0]).toBe(ASKED);
      const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
      main().dispatchEvent(held);
      expect(held.defaultPrevented).toBe(true);
      expect(sent()).toEqual([]);
    });

    it('«تراجع» takes the question back, and the focus stays in the window', async () => {
      await open(MANAGER, `&open=${DRAFT.id}`);
      await page.press('تأكيد الإتلاف');
      await page.press('تراجع');
      expect(steps()).toEqual(['تأكيد الإتلاف', 'إلغاء المسودة', 'حذف']);
      expect(document.activeElement).toBe(main());
      expect(words(page.byId('material-out-window'))).toContain('لا يُخصم شيء من المخزن قبل التأكيد.');
      expect(sent()).toEqual([]);
    });

    it('the question goes when another record opens and when the window closes', async () => {
      await open(MANAGER, `&open=${DRAFT.id}`);
      for (const other of [`&open=${BACK.id}`, '']) {
        await page.press('تأكيد الإتلاف');
        expect(steps()[0]).toBe(ASKED);
        await harness.navigateByUrl(`/kitchen/supply?tab=returns${other}`);
        await settle();
        await harness.navigateByUrl(`/kitchen/supply?tab=returns&open=${DRAFT.id}`);
        await settle();
        expect(steps()[0]).toBe('تأكيد الإتلاف');
      }
      expect(sent()).toEqual([]);
    });

    it('from its row, for who may confirm: its window opens on the question; only a draft has the button', async () => {
      await open(MANAGER);
      expect(page.buttons().filter((b) => b === 'تأكيد')).toHaveLength(1);
      await page.press('تأكيد');
      expect(sent()).toEqual([]);
      expect(url()).toContain(`open=${DRAFT.id}`);
      await page.press(ASKED);
      confirmation().flush({});
      await settle();
      reads(WRITE_OFFS).forEach((r) => r.flush([{ ...DRAFT, status: 'Confirmed', confirmedAtUtc: '2026-12-25T09:00:00Z' }, DONE, OFF]));
      await settle();
      expect(page.buttons()).not.toContain('تأكيد');
      expect(lists()[3]).toBe('تنتظر التأكيد 0');
    });

    it('from its row while another record is open, the window moves to it and asks', async () => {
      await open(MANAGER, `&open=${BACK.id}`);
      await page.press('تأكيد');
      expect(url()).toContain(`open=${DRAFT.id}`);
      expect(steps()[0]).toBe(ASKED);
    });

    it('cannot be sent twice while the list reads itself again', async () => {
      await open(MANAGER, `&open=${DRAFT.id}`);
      await page.press('تأكيد الإتلاف');
      await page.press(ASKED);
      confirmation().flush({});
      await settle();
      expect(main().disabled).toBe(true);
      await page.press('تأكيد');
      expect(sent()).toEqual([]);
    });

    it('refused, its window says why beside the button, and asks again from the start', async () => {
      await open(MANAGER);
      await page.press('تأكيد');
      await page.press(ASKED);
      const why = refusal('Stock.Insufficient', 'الرصيد المشترك من طماطم لا يكفي.');
      confirmation().flush(why.body, why.options);
      await settle();
      reads(WRITE_OFFS).forEach((r) => r.flush([DRAFT]));
      await settle();
      expect(words(root().querySelector('.foot'))).toContain('الرصيد المشترك من طماطم لا يكفي.');
      expect(steps()[0]).toBe('تأكيد الإتلاف');
      await page.press('تأكيد الإتلاف');
      expect(sent()).toEqual([]);
      expect(words(root().querySelector('.foot'))).not.toContain('الرصيد المشترك من طماطم لا يكفي.');
    });

    it('refused after another record was opened, that one stays open and nothing is said in it', async () => {
      await open(MANAGER, `&open=${DRAFT.id}`);
      await page.press('تأكيد الإتلاف');
      await page.press(ASKED);
      await harness.navigateByUrl(`/kitchen/supply?tab=returns&open=${BACK.id}`);
      await settle();
      const why = refusal('Stock.Insufficient', 'الرصيد المشترك من طماطم لا يكفي.');
      confirmation().flush(why.body, why.options);
      await settle();
      expect(url()).toContain(`open=${BACK.id}`);
      expect(words(root())).not.toContain('الرصيد المشترك من طماطم لا يكفي.');
      const [toast] = TestBed.inject(ToastBus).messages();
      expect(toast).toMatchObject({ kind: 'danger' });
      expect(toast.text).toContain(DRAFT.number);
      expect(toast.text).toContain('الرصيد المشترك من طماطم لا يكفي.');
    });

    it('the question about cancelling a draft goes when another record is opened', async () => {
      await open(COOK, `&open=${DRAFT.id}`);
      await page.press('إلغاء المسودة');
      const asked = page.buttons().filter((b) => b === 'إلغاء المسودة').length;
      await harness.navigateByUrl(`/kitchen/supply?tab=returns&open=${idAt('2026-12-25T09:00:00Z', 5)}`);
      await settle();
      expect(asked).toBe(2);
      expect(page.buttons()).not.toContain('إلغاء المسودة');
    });

    it('a cook sees the draft and may cancel it, but not confirm it', async () => {
      await open(COOK, `&open=${DRAFT.id}`);
      expect(page.buttons()).not.toContain('تأكيد');
      expect(page.buttons()).not.toContain('تأكيد الإتلاف');
      expect(page.buttons()).toContain('إلغاء المسودة');
      expect(words(page.byId('material-out-window'))).toContain('لا يُخصم شيء من المخزن قبل التأكيد.');
    });

    it('cancelling a draft asks first, then sends', async () => {
      await open(COOK, `&open=${DRAFT.id}`);
      await page.press('إلغاء المسودة');
      http.expectNone({ method: 'POST', url: `${WRITE_OFFS}/${DRAFT.id}/cancel` });
      await page.press('إلغاء المسودة', 1);
      http.expectOne({ method: 'POST', url: `${WRITE_OFFS}/${DRAFT.id}/cancel` }).flush(null);
      await settle();
      reads(WRITE_OFFS).forEach((r) => r.flush([{ ...DRAFT, status: 'Cancelled' }]));
      await settle();
      expect(page.buttons()).not.toContain('إلغاء المسودة');
    });
  });

  describe('the window of one record', () => {
    it('a return says where it went, with its transfer, and has no step', async () => {
      await open(MANAGER.filter((p) => !p.endsWith('.Delete')), `&open=${BACK.id}`);
      const window = words(page.byId('material-out-window'));
      for (const text of ['النوعمرتجع', 'إلى المخزنالمخزن الرئيسي', 'التحويلST_000031', 'السببزائد عن الحاجة', 'البند مرتجع عام']) expect(window).toContain(text);
      expect(page.all('.foot ams-button button')).toEqual([]);
    });

    it('a write-off says why, with its items; a hidden value is «—», never 0', async () => {
      await open(COOK, `&open=${DONE.id}`);
      const window = words(page.byId('material-out-window'));
      expect(window).toContain('السببمنتهي الصلاحية');
      expect(window).toContain('كيس مفتوح');
      expect(window).toContain('SA_000005');
      expect(page.all('.lines tbody tr').map((r) => [...r.children].map(words))).toEqual([['بصل', '4', '30.00 ج.م.'], ['أرز', '1', '—']]);
    });

    it('the line is a link only for who may open it', async () => {
      await open(COOK, `&open=${DONE.id}`);
      expect(page.all('a[href*="/kitchen/lines/pl1"]').length).toBeGreaterThan(0);
      await open(COOK.filter((p) => p !== SEES_LINES), `&open=${DONE.id}`);
      expect(page.all('a[href*="/kitchen/lines/"]')).toEqual([]);
      expect(words(page.byId('material-out-window'))).toContain('KPO_000140');
    });

    it('deleting asks the server about the record\'s own kind, and only who may delete that kind is offered it', async () => {
      await open(MANAGER, `&open=${BACK.id}`);
      await page.press('حذف');
      http.expectOne(`${RETURNS}/${BACK.id}/delete-preview`);
      await open(MANAGER, `&open=${DONE.id}`);
      await page.press('حذف');
      http.expectOne(`${WRITE_OFFS}/${DONE.id}/delete-preview`);
      await open([...COOK, 'Kitchen.MaterialReturns.Delete', CONFIRMS], `&open=${DONE.id}`);
      expect(page.buttons()).not.toContain('حذف');
    });

    it('a record that is not there says so', async () => {
      await open(COOK, '&open=nothing');
      expect(words(page.byId('material-out-window'))).toContain('هذا السجل غير موجود.');
    });
  });
});
