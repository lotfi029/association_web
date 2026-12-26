import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LineOtherCost, ProductionExtraSummary } from '@data/kitchen/models/kv2.model';
import { ToastBus } from '@util/toast-bus';
import { reader, screen, words } from '../meals-out/hand-out.fixture';
import { COOK, MANAGER, lineProviders, newWorld, writes, type LineWorld } from './line.fixture';
import { KitchenLineWindow } from './line-window';

const LINE = '/api/kitchen/production-lines/l1';
const EXTRAS = '/api/kitchen/extras';
const COSTS = `${LINE}/other-costs`;
const lost = (done: string) => `انقطع الاتصال قبل وصول الرد، وقد يكون ${done}. راجع حالته قبل المحاولة مرة أخرى.`;
const SAFE = 'انقطع الاتصال قبل وصول الرد. أعد المحاولة، ولن يتكرر الطلب.';

const extra = (over: Partial<ProductionExtraSummary> = {}): ProductionExtraSummary => ({
  id: 'x1', number: 'KXR_000001', lineId: 'l1', lineNumber: 'KPO_0001', mealId: 'm1', mealNameAr: 'أرز بالدجاج', itemId: 'i2', itemNameAr: 'بهارات', kind: 'OutsideRecipe',
  quantity: 2, reasonCategory: 'SponsorTaste', reasonText: 'طلب الراعي', charge: 'Production', estimatedValue: 30, status: 'Approved', requestedByEmployeeId: 'e1',
  requestedAtUtc: '2026-12-24T09:00:00Z', suggestRecipeUpdate: false, cancellable: true, editable: true, ...over,
});
const cost = (over: Partial<LineOtherCost> = {}): LineOtherCost => ({
  id: 'c1', lineId: 'l1', lineNumber: 'KPO_0001', lineNameAr: null, nameAr: 'عمالة طبخ', unitAmount: 50, quantity: 3, total: 150, note: null, expenseId: 'e1',
  expenseNumber: 'EXP_000007', paymentStatus: 'Draft', paymentNeedsReview: false, byEmployeeId: null, atUtc: '2026-12-24T09:00:00Z', ...over,
});

describe('a line\'s materials and costs, edited in their rows', () => {
  let fixture: ComponentFixture<KitchenLineWindow>;
  let w: LineWorld;

  beforeEach(() => screen());
  afterEach(() => TestBed.resetTestingModule());

  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  const root = () => fixture.nativeElement as HTMLElement;
  const page = reader(root, settle);
  async function open(tab: 'materials' | 'cost', world: Partial<LineWorld> = {}): Promise<void> {
    TestBed.resetTestingModule();
    w = newWorld(world);
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...lineProviders(w)] });
    fixture = TestBed.createComponent(KitchenLineWindow);
    fixture.componentRef.setInput('lineId', 'l1');
    fixture.componentRef.setInput('tab', tab);
    await settle();
  }
  const sent = () => writes(w).map((c) => [c.method, c.url, c.body]);
  const inside = (id: string) => reader(() => page.byId(id)!, settle);
  const dialogs = () => page.all('[role="dialog"]').length;
  const status = () => words(page.byId('drawer-chips'));
  const read = (url: string) => w.calls.filter((c) => c.method === 'GET' && c.url === url).length;

  describe('«المواد»: what the line needs', () => {
    it('shows what is needed, available, on the way and short', async () => {
      await open('materials', { status: 'AwaitingMaterials', toBuy: 2, orders: [{ id: 'po1', number: 'PO_1', status: 'InProgress' }] });
      const table = page.byId('line-materials-table')!;
      expect([...table.querySelectorAll('thead th')].slice(0, 5).map(words)).toEqual(['الصنف', 'المطلوب', 'المتاح', 'في الطريق', 'ينقص']);
      expect([...table.querySelectorAll('tbody tr:first-child td')].slice(0, 4).map(words)).toEqual(['5', '0', '3', '2']);
      expect(words(table.querySelector('tbody th'))).toContain('كجم');
    });

    it('a finished line shows what it used, because nothing is short any more', async () => {
      await open('materials', { status: 'Produced', runCount: 1, retained: 1 });
      const table = page.byId('line-materials-table')!;
      expect([...table.querySelectorAll('thead th')].map(words)).toEqual(['الصنف', 'المطلوب', 'المستهلك', 'الهدر', 'المتبقي']);
      expect(read(`${LINE}/materials`)).toBe(0);
    });

    it('values show to who may see costs, and are not drawn for others', async () => {
      await open('materials');
      expect(words(page.byId('line-materials-table'))).toContain('القيمة');
      await open('materials', { held: COOK });
      expect(words(page.byId('line-materials-table'))).not.toContain('القيمة');
      expect(words(page.byId('line-materials-table'))).not.toContain('ج.م');
    });

    it('a failed read can be tried again', async () => {
      await open('materials', { refuse: { [`GET ${LINE}/materials`]: 'x' } });
      expect(page.byId('line-materials-table')).toBeNull();
      w.refuse = {};
      await page.press('إعادة المحاولة');
      expect(page.byId('line-materials-table')).not.toBeNull();
    });
  });

  describe('«المواد الإضافية»: adding', () => {
    const add = () => inside('extra-add');
    const pickSalt = () => add().choose('الصنف', 0);

    it('asks only for the item and the quantity, and leaves the rest to the API', async () => {
      await open('materials');
      expect(page.all('[data-testid="extra-add"] label').map(words)).toEqual(['الصنف', 'الكمية']);
      await pickSalt();
      await add().type(add().field('الكمية (كجم)'), '2');
      await add().press('إضافة');
      expect(sent()).toEqual([['POST', EXTRAS, { lineId: 'l1', itemId: 'i3', quantity: 2, kind: null, reasonCategory: null, reasonText: null, charge: null }]]);
      expect(dialogs()).toBe(1);
      // The row is empty again, for the next one.
      expect(add().field('الكمية').value).toBe('');
      expect(add().has('الصنف')).toBe(true);
    });

    it('the kind, the reason and the charge can be changed', async () => {
      await open('materials');
      await pickSalt();
      await add().type(add().field('الكمية (كجم)'), '2');
      await add().press('النوع والسبب والتحميل');
      await add().type(add().field('النوع'), 'RecipeIncrease');
      await add().type(add().field('السبب'), 'Packaging');
      await add().type(add().field('على حساب'), 'KitchenOverhead');
      await add().type(add().field('ملاحظة'), 'للتغليف');
      await add().press('إضافة');
      expect(sent()[0][2]).toEqual({ lineId: 'l1', itemId: 'i3', quantity: 2, kind: 'RecipeIncrease', reasonCategory: 'Packaging', reasonText: 'للتغليف', charge: 'KitchenOverhead' });
    });

    it.each([
      ['Ready', 'عاد البند إلى «بانتظار المواد»'],
      ['AwaitingMaterials', 'تُضاف إلى ما ينقص البند'],
      ['InProduction', 'يبقى البند «قيد الإنتاج»'],
    ])('before adding, a %s line says what an extra the store cannot cover does', async (st, says) => {
      await open('materials', { status: st });
      expect(words(page.byId('extra-before'))).toContain(says);
    });

    it('after adding, the window shows the line\'s new status from the API, and its new materials', async () => {
      await open('materials');
      expect(status()).toBe('جاهز للإنتاج');
      await pickSalt();
      await add().type(add().field('الكمية (كجم)'), '2');
      Object.assign(w, { status: 'AwaitingMaterials', toBuy: 2, extras: [extra({ id: 'x9', itemNameAr: 'بصل' })] });
      await add().press('إضافة');
      expect(status()).toBe('بانتظار المواد');
      expect(words(page.byId('extra-row-x9'))).toContain('بصل');
      expect([...page.byId('line-materials-table')!.querySelectorAll('tbody tr:first-child td')].slice(3, 4).map(words)).toEqual(['2']);
      expect(words(page.byId('extra-before'))).toContain('تُضاف إلى ما ينقص البند');
    });

    it('nothing is sent without an item and a quantity', async () => {
      await open('materials');
      await add().press('إضافة');
      expect(words(page.byId('extra-add'))).toContain('اختر الصنف.');
      await pickSalt();
      await add().press('إضافة');
      expect(words(page.byId('extra-add'))).toContain('الكمية مطلوبة.');
      expect(sent()).toEqual([]);
    });

    it('a refusal says why in the server\'s words and keeps what was typed, also on another tab', async () => {
      await open('materials', { refuse: { [`POST ${EXTRAS}`]: 'هذه المادة غير مفعّلة ولا يمكن طلبها.' } });
      await pickSalt();
      await add().type(add().field('الكمية (كجم)'), '2');
      await add().press('إضافة');
      expect(words(page.byId('extra-add')!.querySelector('[role="alert"]'))).toBe('هذه المادة غير مفعّلة ولا يمكن طلبها.');
      const go = async (id: string) => {
        root().querySelector<HTMLElement>(`[data-inner-tab-id="${id}"]`)!.click();
        await settle();
      };
      await go('now');
      await go('materials');
      expect(add().field('الكمية (كجم)').value).toBe('2');
      expect(words(page.byId('extra-add'))).toContain('ملح');
    });

    it.each([0, 504])('an answer lost with %i says that adding again is safe, and keeps what was typed until the next change', async (status) => {
      await open('materials', { lose: { [`POST ${EXTRAS}`]: status } });
      await pickSalt();
      await add().type(add().field('الكمية (كجم)'), '2');
      w.extras = [extra({ id: 'x9', itemNameAr: 'ملح' })];
      await add().press('إضافة');
      const said = () => words(page.byId('extra-add')!.querySelector('[role="alert"]'));
      expect(said()).toBe(SAFE);
      // «الآن» prints with the card from any tab: the sentence is not part of it.
      expect(page.all('[role="alert"]').filter((a) => !a.closest('[data-testid="extra-add"]') && !a.classList.contains('no-print'))).toEqual([]);
      expect(page.byId('extra-row-x9')).not.toBeNull();
      expect(sent().length).toBe(1);
      await add().type(add().field('الكمية (كجم)'), '3');
      expect(said()).toBe('');
    });

    it('an answer lost with the line unreadable after it is still said', async () => {
      await open('materials', { lose: { [`POST ${EXTRAS}`]: 0 } });
      await pickSalt();
      await add().type(add().field('الكمية (كجم)'), '2');
      w.lose[`GET ${LINE}`] = 0;
      await add().press('إضافة');
      expect(page.byId('extra-add')).toBeNull();
      expect(page.all('[role="alert"]').map(words)).toContain(SAFE);
    });

    it('an answer lost after the line was left is a toast', async () => {
      const late = new Subject<void>();
      await open('materials', { hold: { [`POST ${EXTRAS}`]: late }, lose: { [`POST ${EXTRAS}`]: 0 } });
      await pickSalt();
      await add().type(add().field('الكمية (كجم)'), '2');
      await add().press('إضافة');
      fixture.componentRef.setInput('lineId', 'l2');
      await settle();
      late.next();
      await settle();
      expect(TestBed.inject(ToastBus).messages().map((m) => [m.kind, m.text])).toEqual([['danger', lost('الصنف أُضيف إلى البند')]]);
      expect(page.all('[role="alert"]')).toEqual([]);
    });

    it('its value can be seen before adding, by who may see costs', async () => {
      await open('materials');
      await pickSalt();
      await add().type(add().field('الكمية (كجم)'), '2');
      await add().press('النوع والسبب والتحميل');
      await add().press('معاينة القيمة');
      expect(words(page.byId('extra-preview'))).toContain('30.00 ج.م.');
      expect(sent()).toEqual([]);
      await open('materials', { held: MANAGER.filter((p) => !p.startsWith('Kitchen.Costing')) });
      await add().press('النوع والسبب والتحميل');
      expect(page.buttons()).not.toContain('معاينة القيمة');
    });

    it.each<[string, Partial<LineWorld>]>([
      ['a draft', { status: 'Draft' }],
      ['a produced line', { status: 'Produced', runCount: 1 }],
      ['a line in production that has a run', { status: 'InProduction', runCount: 1 }],
      ['a cancelled line', { status: 'Cancelled' }],
      ['who may only read extras', { held: [...COOK, 'Kitchen.Extras.View'] }],
      ['who may only remove them', { held: MANAGER.filter((p) => p !== 'Kitchen.Extras.Create') }],
    ])('is not offered to %s, in the tab or under «المزيد»', async (_, world) => {
      await open('materials', world);
      expect(page.byId('extra-add')).toBeNull();
      expect(root().querySelector('[data-action-id="extra"]')).toBeNull();
    });

    it('needs `Kitchen.Extras.Create` and nothing else', async () => {
      await open('materials', { held: [...COOK, 'Kitchen.Extras.Create'] });
      expect(page.byId('extra-add')).not.toBeNull();
      expect(root().querySelector('[data-action-id="extra"]')).not.toBeNull();
      expect(read(EXTRAS)).toBe(0);
    });
  });

  describe('«المواد الإضافية»: changing and removing', () => {
    const row = () => inside('extra-row-x1');

    it('a new quantity is typed in the row, and the stored kind, reason, note and charge stay', async () => {
      await open('materials', { extras: [extra()] });
      expect(row().buttons()).not.toContain('حفظ');
      await row().type(row().field('الكمية (كجم)'), '3');
      await row().press('حفظ');
      expect(sent()).toEqual([['PUT', `${EXTRAS}/x1`, { quantity: 3, kind: 'OutsideRecipe', reasonCategory: 'SponsorTaste', reasonText: 'طلب الراعي', charge: 'Production' }]]);
      expect(dialogs()).toBe(1);
    });

    it('«تراجع» puts back what is stored', async () => {
      await open('materials', { extras: [extra()] });
      await row().type(row().field('الكمية (كجم)'), '3');
      await row().press('تراجع');
      expect(row().field('الكمية (كجم)').value).toBe('2');
      expect(row().buttons()).not.toContain('حفظ');
    });

    it('is removed in its row, after it says what that does', async () => {
      await open('materials', { extras: [extra()] });
      await row().press('إزالة');
      expect(words(page.byId('extra-row-x1'))).toContain('يعود ما حُجز لها إلى المخزن');
      expect(sent()).toEqual([]);
      w.extras = [];
      await row().press('تأكيد الإزالة');
      expect(sent()).toEqual([['POST', `${EXTRAS}/x1/cancel`, { reason: null }]]);
      expect(page.byId('extra-row-x1')).toBeNull();
      expect(dialogs()).toBe(1);
    });

    it('follows the API\'s own answer: an extra it no longer lets change is only read', async () => {
      await open('materials', { status: 'Produced', runCount: 1, extras: [extra({ editable: false, cancellable: false })] });
      expect(row().buttons()).toEqual([]);
      expect(row().all('input')).toEqual([]);
      expect(words(page.byId('extra-row-x1'))).toContain('2');
    });

    it('changing needs Create and removing needs Cancel', async () => {
      await open('materials', { extras: [extra()], held: MANAGER.filter((p) => p !== 'Kitchen.Extras.Cancel') });
      expect(row().buttons()).toEqual(['النوع والسبب والتحميل']);
      await open('materials', { extras: [extra()], held: MANAGER.filter((p) => p !== 'Kitchen.Extras.Create') });
      expect(row().buttons()).toEqual(['إزالة']);
      expect(row().all('input')).toEqual([]);
    });

    it('a refused change says why, and the row then follows what the API says now', async () => {
      const why = 'تم إنتاج البند، فلا يمكن تعديل هذه المادة الإضافية أو حذفها.';
      await open('materials', { extras: [extra()], refuse: { [`PUT ${EXTRAS}/x1`]: why } });
      await row().type(row().field('الكمية (كجم)'), '3');
      w.extras = [extra({ editable: false, cancellable: false })];
      await row().press('حفظ');
      expect(words(page.byId('extra-row-x1')!.querySelector('[role="alert"]'))).toBe(why);
      expect(row().buttons()).toEqual([]);
    });

    it('a cancelled extra is not on the line any more', async () => {
      await open('materials', { extras: [extra({ status: 'Cancelled', editable: false, cancellable: false })] });
      expect(page.byId('extra-row-x1')).toBeNull();
    });
  });

  describe('«التكلفة»', () => {
    const block = () => words(page.byId('line-cost-block'));

    it('is materials, their waste, the other costs, the total and one meal', async () => {
      await open('cost');
      for (const part of ['المواد', 'هدر المواد', 'تكاليف أخرى', 'الإجمالي', 'تكلفة الوجبة']) expect(block()).toContain(part);
      expect(block()).toContain('تقديري');
      expect(block()).toContain('18.50 ج.م.');
      // What the API did not send is «—», never zero.
      expect(block()).toContain('—');
      expect(block()).not.toContain(' 0.00');
    });

    it('before production the total is the estimate with the extras, not the other costs alone, and «الآن» says the same', async () => {
      await open('cost', { cost: { estCost: 900, otherCost: 100, totalCost: 100, estTotalCost: 1030, totalPerServing: 20, estTotalPerServing: 20.6, wasteCost: 0, parts: [{ part: 'Extras', estimated: 30, current: null, actual: null }] } });
      expect([...page.byId('line-cost-block')!.querySelectorAll('dd')].map(words)).toEqual(['900.00 ج.م.', '30.00 ج.م.', '0.00 ج.م.', '100.00 ج.م.', '1,030.00 ج.م.', '20.60 ج.م.']);
      expect(words(page.byId('line-meal-cost'))).toContain('20.60 ج.م.');
    });

    it('a finished line shows the actual figures', async () => {
      await open('cost', { status: 'Produced', runCount: 1 });
      expect(block()).not.toContain('تقديري');
      expect(block()).toContain('925.00 ج.م.');
    });
  });

  describe('«تكاليف أخرى»', () => {
    const add = () => inside('other-cost-add');
    const row = () => inside('other-cost-row-c1');

    it('is added in a row, by who holds `Kitchen.Costing.Manage`', async () => {
      await open('cost');
      await add().type(add().field('البيان'), 'غاز الطبخ');
      await add().type(add().field('المبلغ'), '19.99');
      await add().type(add().field('العدد'), '2');
      expect(words(page.byId('other-cost-add'))).toContain('39.98 ج.م.');
      w.costs = [cost({ nameAr: 'غاز الطبخ' })];
      await add().press('إضافة');
      expect(sent()).toEqual([['POST', COSTS, { nameAr: 'غاز الطبخ', unitAmount: 19.99, quantity: 2, note: null }]]);
      expect(words(page.byId('other-cost-row-c1'))).toContain('غاز الطبخ');
      expect(add().field('البيان').value).toBe('');
      expect(dialogs()).toBe(1);
      await open('cost', { held: MANAGER.filter((p) => p !== 'Kitchen.Costing.Manage'), costs: [cost()] });
      expect(page.byId('other-cost-add')).toBeNull();
      expect(row().buttons()).toEqual([]);
      expect(words(page.byId('other-cost-row-c1'))).toContain('150.00 ج.م.');
    });

    it.each([0, 504])('an answer lost with %i says that adding again is safe, and keeps what was typed', async (status) => {
      await open('cost', { lose: { [`POST ${COSTS}`]: status } });
      await add().type(add().field('البيان'), 'غاز');
      await add().type(add().field('المبلغ'), '20');
      w.costs = [cost()];
      await add().press('إضافة');
      expect(words(page.byId('other-cost-add')!.querySelector('[role="alert"]'))).toBe(SAFE);
      expect(page.byId('other-cost-row-c1')).not.toBeNull();
      expect(add().field('المبلغ').value).toBe('20');
      expect(sent().length).toBe(1);
    });

    it('a name used before is one click', async () => {
      await open('cost');
      await add().press('غاز');
      expect(add().field('البيان').value).toBe('غاز');
    });

    it.each([
      ['', '10', '1', 'أدخل البيان.'],
      ['غاز', '', '1', 'أدخل مبلغًا أكبر من صفر'],
      ['غاز', '1.999', '1', 'أدخل مبلغًا أكبر من صفر'],
      ['غاز', '10', '', 'أدخل عددًا أكبر من صفر.'],
    ])('«%s» × %s × %s is refused beside the row', async (name, amount, qty, says) => {
      await open('cost');
      await add().type(add().field('البيان'), name);
      await add().type(add().field('المبلغ'), amount);
      await add().type(add().field('العدد'), qty);
      await add().press('إضافة');
      expect(words(page.byId('other-cost-add')!.querySelector('[role="alert"]'))).toContain(says);
      expect(sent()).toEqual([]);
    });

    it('is changed in its row, and its draft expense follows', async () => {
      await open('cost', { costs: [cost()] });
      await row().type(row().field('المبلغ'), '60');
      await row().press('البيان والملاحظة');
      await row().type(row().field('ملاحظة'), 'يومان');
      await row().press('حفظ');
      expect(sent()).toEqual([['PUT', `${COSTS}/c1`, { nameAr: 'عمالة طبخ', unitAmount: 60, quantity: 3, note: 'يومان' }]]);
    });

    it.each<[string, readonly string[], string | null]>([
      ['Draft', ['البيان والملاحظة', 'إزالة'], null],
      ['PendingApproval', ['إزالة'], 'مستند صرفها بانتظار الترحيل في «الحسابات»، فلا تُعدَّل'],
      ['Approved', [], 'فلا تُعدَّل ولا تُزال'],
      ['Recording', ['تحديث'], 'يُسجَّل مستند صرفها'],
      ['Rejected', ['البيان والملاحظة', 'إرسال من جديد', 'إزالة'], 'لم يعد قائمًا'],
      ['Cancelled', ['البيان والملاحظة', 'إرسال من جديد', 'إزالة'], 'لم يعد قائمًا'],
      ['Reversed', ['البيان والملاحظة', 'إرسال من جديد', 'إزالة'], 'لم يعد قائمًا'],
    ])('a cost whose expense is %s offers what the API allows', async (paymentStatus, buttons, says) => {
      await open('cost', { costs: [cost({ paymentStatus })] });
      expect(row().buttons()).toEqual(buttons);
      if (says) expect(words(page.byId('other-cost-row-c1'))).toContain(says);
    });

    it('a cost whose expense was rejected is sent again as it is', async () => {
      await open('cost', { costs: [cost({ paymentStatus: 'Rejected' })] });
      await row().press('إرسال من جديد');
      expect(sent()).toEqual([['PUT', `${COSTS}/c1`, { nameAr: 'عمالة طبخ', unitAmount: 50, quantity: 3, note: null }]]);
    });

    it.each([
      ['Draft', 'يُلغى معها مستند صرفها'],
      ['PendingApproval', 'يُلغى معها مستند صرفها'],
      ['Rejected', 'لا يتغيّر فيها شيء'],
    ])('removing one whose expense is %s says what happens in «الحسابات»', async (paymentStatus, says) => {
      await open('cost', { costs: [cost({ paymentStatus })] });
      await row().press('إزالة');
      expect(words(page.byId('other-cost-row-c1'))).toContain(says);
      expect(words(page.byId('other-cost-row-c1'))).toContain('«الحسابات»');
      expect(sent()).toEqual([]);
      w.costs = [];
      await row().press('تأكيد الإزالة');
      expect(sent().map((c) => c.slice(0, 2))).toEqual([['DELETE', `${COSTS}/c1`]]);
      expect(page.byId('other-cost-row-c1')).toBeNull();
      expect(dialogs()).toBe(1);
    });

    it('a refused removal says why in its row', async () => {
      const why = 'دُفعت التكلفة من صندوق البند.';
      await open('cost', { costs: [cost()], refuse: { [`DELETE ${COSTS}/c1`]: why } });
      await row().press('إزالة');
      w.costs = [cost({ paymentStatus: 'Approved' })];
      await row().press('تأكيد الإزالة');
      expect(words(page.byId('other-cost-row-c1')!.querySelector('[role="alert"]'))).toBe(why);
      expect(row().buttons()).toEqual([]);
    });

    it('a cancelled line takes no cost and no change, but one can still be removed', async () => {
      await open('cost', { status: 'Cancelled', costs: [cost()] });
      expect(page.byId('other-cost-add')).toBeNull();
      expect(row().buttons()).toEqual(['إزالة']);
    });

    it('a line with no fund says so instead of offering a call that is refused', async () => {
      await open('cost', { status: 'Draft', fundId: null, costs: [cost({ paymentStatus: 'Rejected' })] });
      expect(page.byId('other-cost-add')).toBeNull();
      expect(words(page.byId('other-cost-no-fund'))).toContain('صندوق');
      expect(row().buttons()).toEqual(['إزالة']);
    });
  });
});
