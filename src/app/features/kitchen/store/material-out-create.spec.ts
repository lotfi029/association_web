import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reader, refusal, screen, words } from '../meals-out/hand-out.fixture';
import { COOK, idAt, LINES, MANAGER, materialReturn, outProviders, RETURNS, SEES_LINES, STORE, storeItem, WAREHOUSES, WRITE_OFFS, WRITES_OFF, writeOff } from './material-out.fixture';
import { MaterialOutList } from './material-out-list';

const LINE = { id: 'pl1', number: 'KPO_000140', status: 'InProduction', mealNameAr: 'عدس بالخضار', displayNameAr: 'عدس الجمعة' };
const DONE_LINE = { ...LINE, id: 'pl2', number: 'KPO_000139', status: 'Produced', displayNameAr: 'أرز الخميس' };
const DRAFT_LINE = { ...LINE, id: 'pl3', number: 'KPO_000141', status: 'Draft', displayNameAr: 'فول السبت' };

describe('MaterialOutCreate: «صادر جديد»', () => {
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
  const form = (): HTMLElement | null => page.byId('material-out-create');
  const options = (label: string): string[] => [...page.field(label).querySelectorAll('option')].map(words).filter(Boolean);
  const flush = (path: string, body: unknown): void => http.match((r) => r.method === 'GET' && r.url === path).forEach((r) => r.flush(body as object));
  const asked = (path: string): number => http.match((r) => r.method === 'GET' && r.url === path).length;

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  /** What the open window reads. */
  async function answer(): Promise<void> {
    flush(STORE, { items: [storeItem(), storeItem({ itemId: 'i2', itemNameAr: 'طماطم', qty: 5, attributed: 0, shared: 5 }), storeItem({ itemId: 'i9', itemNameAr: 'نفد', qty: 0, shared: 0 }), storeItem({ itemId: 'i8', itemNameAr: 'ملح في الطريق', qty: 0, attributed: 0, shared: 0, inTransit: 5 })] });
    flush(LINES, [LINE, DONE_LINE, DRAFT_LINE]);
    flush(WAREHOUSES, [{ id: 'wh1', nameAr: 'المخزن الرئيسي', isActive: true }, { id: 'wh3', nameAr: 'مخزن الدور الثاني', isActive: true }, { id: 'wh2', nameAr: 'مخزن مغلق', isActive: false }]);
    await settle();
  }
  async function open(held: readonly string[], query = ''): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'kitchen/supply', component: MaterialOutList }]), ...outProviders(held)] });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create(`/kitchen/supply?tab=returns${query}`);
    await settle();
    flush(RETURNS, [materialReturn()]);
    flush(WRITE_OFFS, [writeOff()]);
    await settle();
  }
  async function start(held: readonly string[], query = ''): Promise<void> {
    await open(held, query);
    await page.press('صادر جديد');
    await answer();
  }
  const fillItem = async (nth: number, itemId: string, qty: string): Promise<void> => {
    await page.type(page.field('الصنف', nth), itemId);
    await page.type(page.field('الكمية', nth), qty);
  };

  describe('the kind first', () => {
    it('asks for the kind, and nothing else before it is chosen', async () => {
      await start(MANAGER);
      expect(page.all('[role="radio"]').map(words)).toEqual(expect.arrayContaining(['مرتجع', 'إتلاف']));
      for (const label of ['السبب', 'إلى المخزن', 'البند', 'الصنف']) expect(page.has(label), label).toBe(false);
      await page.press('حفظ');
      expect(words(form())).toContain('اختر النوع.');
      http.expectNone((r) => r.method === 'POST');
    });

    it('then only the fields of that kind', async () => {
      await start(MANAGER);
      await page.press('إتلاف');
      await answer();
      expect(page.has('إلى المخزن')).toBe(false);
      expect(options('السبب')).toEqual(expect.arrayContaining(['منتهي الصلاحية', 'فاسد', 'تالف', 'غير ذلك']));
      expect(page.buttons()).toContain('حفظ مسودة');
      await page.press('مرتجع');
      await answer();
      expect(page.has('إلى المخزن')).toBe(true);
      expect(page.field('السبب').tagName).not.toBe('SELECT');
      expect(page.buttons()).toContain('حفظ وإرجاع');
      expect(page.buttons()).not.toContain('حفظ مسودة');
    });

    it('a cook writes a write-off only: there is no return to choose', async () => {
      await start(COOK);
      expect(page.all('[role="radio"]')).toEqual([]);
      expect(words(form())).toContain('إتلاف');
      expect(words(form())).not.toContain('مرتجع');
      expect(page.has('إلى المخزن')).toBe(false);
      expect(page.buttons()).toContain('حفظ مسودة');
      expect(asked(WAREHOUSES)).toBe(0);
    });

    it('who may make neither has no button', async () => {
      await open(COOK.filter((p) => p !== WRITES_OFF));
      expect(page.buttons()).not.toContain('صادر جديد');
      await open(MANAGER.filter((p) => p !== 'Kitchen.Stock.View'));
      expect(page.buttons()).not.toContain('صادر جديد');
    });

    it('opens on the kind of the list or of the address, never on one that is not allowed', async () => {
      await start(MANAGER, '&part=returns');
      expect(page.has('إلى المخزن')).toBe(true);
      await open(MANAGER, '&part=write-offs&new=1');
      expect(form()).not.toBeNull();
      expect(page.buttons()).toContain('حفظ مسودة');
      expect(url()).not.toContain('new=1');
      await open(COOK, '&part=returns&new=1');
      expect(form()).toBeNull();
    });
  });

  describe('a write-off', () => {
    it('is saved as a draft, then its window opens', async () => {
      await start(COOK);
      await page.type(page.field('السبب'), 'Spoiled');
      await page.type(page.field('البند'), 'pl1');
      await fillItem(0, 'i2', '1.5');
      await page.press('إضافة صنف');
      await fillItem(1, 'i1', '2');
      await page.press('حفظ مسودة');
      const sent = http.expectOne({ method: 'POST', url: WRITE_OFFS });
      expect(sent.request.body).toEqual({ lineId: 'pl1', reason: 'Spoiled', notes: null, lines: [{ itemId: 'i2', qty: 1.5 }, { itemId: 'i1', qty: 2 }] });
      const id = idAt('2026-12-25T09:00:00Z', 9);
      sent.flush({ id });
      await settle();
      http.expectNone((r) => r.url.endsWith('/confirm'));
      flush(RETURNS, [materialReturn()]);
      flush(WRITE_OFFS, [writeOff({ id, number: 'KMW_000010' })]);
      await settle();
      expect(form()).toBeNull();
      expect(url()).toContain(`open=${id}`);
      expect(words(page.byId('material-out-window'))).toContain('لا يُخصم شيء من المخزن قبل التأكيد.');
    });

    it('needs a reason, and each item once with a right quantity', async () => {
      await start(COOK);
      const says = async (text: string): Promise<void> => {
        await page.press('حفظ مسودة');
        expect(words(form())).toContain(text);
        http.expectNone((r) => r.method === 'POST');
      };
      await says('اختر السبب.');
      await page.type(page.field('السبب'), 'Other');
      await says('اختر الصنف في كل سطر.');
      await fillItem(0, 'i1', '0');
      await says('بثلاث خانات عشرية على الأكثر');
      await fillItem(0, 'i1', '1.2345');
      await says('بثلاث خانات عشرية على الأكثر');
      await fillItem(0, 'i1', '1.234');
      await page.press('إضافة صنف');
      await fillItem(1, 'i1', '1');
      await says('كل صنف مرة واحدة.');
      await page.press('حذف السطر', 1);
      await page.press('حفظ مسودة');
      expect(http.expectOne({ method: 'POST', url: WRITE_OFFS }).request.body.lines).toEqual([{ itemId: 'i1', qty: 1.234 }]);
    });

    it('takes a quantity of three decimals as it is typed', async () => {
      await start(COOK);
      await page.type(page.field('السبب'), 'Other');
      await fillItem(0, 'i1', '1.001');
      await page.press('إضافة صنف');
      await fillItem(1, 'i2', '1.005');
      await page.press('حفظ مسودة');
      expect(http.expectOne({ method: 'POST', url: WRITE_OFFS }).request.body.lines).toEqual([{ itemId: 'i1', qty: 1.001 }, { itemId: 'i2', qty: 1.005 }]);
    });

    it('offers what the store holds, the shared part unless a line is named, and only lines still at work', async () => {
      await start(COOK);
      expect(options('الصنف').join()).toContain('بصل (المشترك 3)');
      expect(options('الصنف').join()).not.toContain('نفد');
      // Bought and not received: the store lists it (association_docs#96), and there is none of it to give.
      expect(options('الصنف').join()).not.toContain('ملح في الطريق');
      expect(options('البند').join()).toContain('عدس الجمعة');
      expect(options('البند').join()).not.toMatch(/أرز الخميس|فول السبت/);
      await page.type(page.field('البند'), 'pl1');
      expect(options('الصنف').join()).toContain('بصل (الرصيد 10)');
    });

    it('without the lines there is no line to choose, and none is asked for', async () => {
      await open(COOK.filter((p) => p !== SEES_LINES));
      await page.press('صادر جديد');
      expect(asked(LINES)).toBe(0);
      expect(page.has('البند')).toBe(false);
    });
  });

  describe('a return', () => {
    it('is sent to an active main warehouse, and shown in a list that holds it', async () => {
      await start(MANAGER, '&part=waiting');
      await page.press('مرتجع');
      await answer();
      expect(options('إلى المخزن').join()).toContain('المخزن الرئيسي');
      expect(options('إلى المخزن').join()).not.toContain('مخزن مغلق');
      expect(options('البند').join()).toContain('أرز الخميس');
      await page.press('حفظ وإرجاع');
      expect(words(form())).toContain('اختر المخزن.');
      await page.type(page.field('إلى المخزن'), 'wh1');
      await page.type(page.field('السبب'), ' زائد ');
      await fillItem(0, 'i1', '3');
      await page.press('حفظ وإرجاع');
      const sent = http.expectOne({ method: 'POST', url: RETURNS });
      expect(sent.request.body).toEqual({ lineId: null, targetWarehouseId: 'wh1', reason: 'زائد', lines: [{ itemId: 'i1', qty: 3 }] });
      const id = idAt('2026-12-25T09:00:00Z', 8);
      sent.flush(materialReturn({ id }));
      await settle();
      expect(url()).toContain(`open=${id}`);
      expect(url()).not.toContain('part=');
    });

    it('refused, it says why in the server\'s words and keeps what was typed', async () => {
      await start(MANAGER, '&part=returns');
      await page.type(page.field('إلى المخزن'), 'wh1');
      await fillItem(0, 'i1', '9');
      await page.press('حفظ وإرجاع');
      const why = refusal('Stock.Insufficient', 'المشترك من بصل 3 فقط.');
      http.expectOne({ method: 'POST', url: RETURNS }).flush(why.body, why.options);
      await settle();
      await answer();
      expect(words(form())).toContain('المشترك من بصل 3 فقط.');
      expect(page.field('الكمية').value).toBe('9');
      expect(page.field('إلى المخزن').value).toBe('wh1');
    });
  });

  describe('the store it is taken from', () => {
    const AWAY = { ...LINE, id: 'pl4', number: 'KPO_000142', displayNameAr: 'كشري الأحد', warehouseId: 'w2' };
    /** The API's answer for one warehouse (`null` = the default). */
    const storeOf = async (warehouseId: string | null, storeNameAr: string, items: readonly unknown[]): Promise<void> => {
      http.expectOne((r) => r.method === 'GET' && r.url === STORE && r.params.get('warehouseId') === warehouseId).flush({ storeWarehouseId: warehouseId ?? 'w1', storeNameAr, items });
      await settle();
    };
    async function begin(kind: string): Promise<void> {
      await open(MANAGER);
      await page.press('صادر جديد');
      await page.press(kind);
      await storeOf(null, 'مخزن المطبخ', [storeItem({ shared: 8 }), storeItem({ itemId: 'i2', itemNameAr: 'طماطم', qty: 5, attributed: 0, shared: 5 })]);
      flush(LINES, [LINE, AWAY]);
      flush(WAREHOUSES, [{ id: 'wh1', nameAr: 'المخزن الرئيسي', isActive: true }]);
      await settle();
    }
    const sends = (): number => http.match((r) => r.method === 'POST').length;

    it.each([
      ['مرتجع', 'حفظ وإرجاع'],
      ['إتلاف', 'حفظ مسودة'],
    ])('%s: a line\'s goods are those of its own warehouse', async (kind) => {
      await begin(kind);
      expect(options('الصنف').join()).toContain('طماطم');
      await page.type(page.field('البند'), 'pl4');
      await storeOf('w2', 'مخزن الفرع', [storeItem({ itemId: 'i5', itemNameAr: 'عدس', qty: 6, shared: 1 })]);
      expect(options('الصنف').join()).toContain('عدس (الرصيد 6)');
      expect(options('الصنف').join()).not.toMatch(/بصل|طماطم/);
      await page.type(page.field('البند'), '');
      await storeOf(null, 'مخزن المطبخ', [storeItem()]);
      expect(options('الصنف').join()).toContain('بصل (المشترك 3)');
    });

    it.each([
      ['مرتجع', 'حفظ وإرجاع', RETURNS],
      ['إتلاف', 'حفظ مسودة', WRITE_OFFS],
    ])('%s: what the other warehouse does not hold is said, and not sent', async (kind, save, address) => {
      await begin(kind);
      if (kind === 'مرتجع') await page.type(page.field('إلى المخزن'), 'wh1');
      else await page.type(page.field('السبب'), 'Spoiled');
      await fillItem(0, 'i1', '7');
      await page.press('إضافة صنف');
      await fillItem(1, 'i2', '2');
      await page.type(page.field('البند'), 'pl4');
      await page.press(save);
      expect(sends()).toBe(0); // what that warehouse holds is not known yet
      await storeOf('w2', 'مخزن الفرع', [storeItem({ qty: 4, shared: 0 })]);
      expect(words(form())).toContain('المتاح من «بصل» في «مخزن الفرع» 4 فقط.');
      expect(words(form())).toContain('«طماطم» غير موجود في «مخزن الفرع».');
      await page.press(save);
      expect(sends()).toBe(0);
      await page.press('حذف السطر', 1);
      expect(words(form())).not.toContain('طماطم');
      await page.type(page.field('الكمية'), '4');
      expect(words(form())).not.toContain('فقط.');
      await page.press(save);
      expect(http.expectOne({ method: 'POST', url: address }).request.body).toMatchObject({ lineId: 'pl4', lines: [{ itemId: 'i1', qty: 4 }] });
    });

    it('another kind lets go of the line, so its goods are those of the kitchen\'s store again', async () => {
      await begin('مرتجع');
      await page.type(page.field('البند'), 'pl4');
      await storeOf('w2', 'مخزن الفرع', [storeItem({ itemId: 'i5', itemNameAr: 'عدس', qty: 6 })]);
      await fillItem(0, 'i5', '2');
      await page.press('إتلاف');
      await storeOf(null, 'مخزن المطبخ', [storeItem()]);
      expect(words(form())).toContain('«عدس» غير موجود في «مخزن المطبخ».');
      await page.type(page.field('السبب'), 'Spoiled');
      await page.press('حفظ مسودة');
      expect(sends()).toBe(0);
    });
  });

  describe('the one-time number of a return', () => {
    const fill = async (): Promise<void> => {
      await page.type(page.field('إلى المخزن'), 'wh1');
      await fillItem(0, 'i1', '3');
    };
    /** Presses save; the request, with its number. */
    const save = async () => {
      await page.press('حفظ وإرجاع');
      const request = http.expectOne({ method: 'POST', url: RETURNS });
      return { request, number: request.request.headers.get('Idempotency-Key') };
    };
    const refuse = async (request: Awaited<ReturnType<typeof save>>['request'], code: string, detail: string): Promise<void> => {
      const why = refusal(code, detail);
      request.flush(why.body, why.options);
      await settle();
    };

    it('is kept after a lost answer and after a refusal, and is new after a success', async () => {
      await start(MANAGER, '&part=returns');
      await fill();
      const first = await save();
      expect(first.number).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
      first.request.error(new ProgressEvent('error'));
      await settle();
      await answer();
      const second = await save();
      expect(second.request.request.body).toEqual(first.request.request.body);
      await refuse(second.request, 'Stock.Insufficient', 'لا يكفي.');
      await answer();
      const third = await save();
      third.request.flush(materialReturn());
      await settle();
      expect([second.number, third.number]).toEqual([first.number, first.number]);
      await page.press('صادر جديد');
      await answer();
      if (!page.has('إلى المخزن')) await page.press('مرتجع');
      await answer();
      await fill();
      expect((await save()).number).not.toBe(first.number);
    });

    it('a number that was used: the server\'s words, the lists read again, what was typed kept, and a new number for a new press', async () => {
      await start(MANAGER, '&part=returns');
      await fill();
      const first = await save();
      asked(RETURNS);
      await refuse(first.request, 'Kitchen.RequestAlreadySaved', 'حُفظ هذا الطلب من قبل، ولم يتكرر. راجع السجل، ثم أعد الطلب إذا أردت طلبًا جديدًا.');
      expect(asked(RETURNS)).toBe(1);
      await answer();
      expect(words(form())).toContain('حُفظ هذا الطلب من قبل، ولم يتكرر. راجع السجل، ثم أعد الطلب إذا أردت طلبًا جديدًا.');
      expect(page.field('الكمية').value).toBe('3');
      http.expectNone((r) => r.method === 'POST');
      expect((await save()).number).not.toBe(first.number);
    });

    it('the same press goes again even when the store no longer holds what was returned', async () => {
      await start(MANAGER, '&part=returns');
      await fill();
      // With a line chosen after the items, what its store holds is checked before anything is sent.
      await page.type(page.field('البند'), 'pl1');
      await answer();
      const first = await save();
      first.request.error(new ProgressEvent('error'));
      await settle();
      flush(STORE, { items: [] });
      await answer();
      expect(words(form())).toContain('«بصل» غير موجود');
      const second = await save();
      expect([second.number, second.request.request.body]).toEqual([first.number, first.request.request.body]);
      await refuse(second.request, 'Stock.Insufficient', 'لا يكفي.');
      flush(STORE, { items: [] });
      await answer();
      // Refused, it is no longer a request to repeat: the check is back.
      await page.press('حفظ وإرجاع');
      http.expectNone({ method: 'POST', url: RETURNS });
    });

    it('closed and opened again, the window has a new one', async () => {
      await start(MANAGER, '&part=returns');
      await fill();
      const first = await save();
      first.request.error(new ProgressEvent('error'));
      await settle();
      await answer();
      await page.press('إلغاء');
      await page.press('تجاهل');
      await page.press('صادر جديد');
      await answer();
      await fill();
      expect((await save()).number).not.toBe(first.number);
    });

    it('a write-off is a draft: it carries none, and keeps its warning', async () => {
      await start(COOK);
      await page.type(page.field('السبب'), 'Spoiled');
      await fillItem(0, 'i1', '2');
      await page.press('حفظ مسودة');
      const draft = http.expectOne({ method: 'POST', url: WRITE_OFFS });
      expect(draft.request.headers.has('Idempotency-Key')).toBe(false);
      draft.error(new ProgressEvent('error'));
      await settle();
      expect(words(form())).toContain('انقطع الاتصال قبل وصول الرد، وقد يكون الصادر أُنشئ. راجع قائمة الصادر قبل المحاولة مرة أخرى.');
    });
  });

  it('no answer about a return: making it again is safe, so this is said and the lists are read again', async () => {
    await start(MANAGER, '&part=returns');
    await page.type(page.field('إلى المخزن'), 'wh1');
    await fillItem(0, 'i1', '3');
    await page.press('حفظ وإرجاع');
    http.expectOne({ method: 'POST', url: RETURNS }).error(new ProgressEvent('error'));
    await settle();
    expect(words(form())).toContain('انقطع الاتصال قبل وصول الرد. أعد المحاولة، ولن يتكرر الطلب.');
    expect(asked(RETURNS)).toBe(1);
    expect(page.field('الكمية').value).toBe('3');
  });

  it('says so when the store could not be read, and reads it again', async () => {
    await open(COOK);
    await page.press('صادر جديد');
    http.match((r) => r.url === STORE).forEach((r) => r.flush(null, { status: 500, statusText: 'x' }));
    await settle();
    expect(words(form())).toContain('تعذّر تحميل أصناف المخزن.');
    await page.press('إعادة المحاولة');
    await answer();
    expect(options('الصنف').join()).toContain('بصل');
  });
});
