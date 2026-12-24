import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { COOK, openLine, writes } from './line.fixture';

const FINISH = '/api/kitchen/production-lines/l1/finish';
const PREVIEW = '/api/kitchen/production-lines/l1/run-preview';

/** association_docs#92: «إنهاء الإنتاج» inside «الآن». Its limits are the API's (`FinishProductionLine.cs`, `RunRules.cs`). */
describe('finishing a line in «الآن»', () => {
  afterEach(() => TestBed.resetTestingModule());
  const inProduction = { status: 'InProduction' };

  it('opens filled as planned: the servings, and what each material used', async () => {
    const line = await openLine(inProduction);
    expect(line.field('عدد الحصص المنتجة')!.value).toBe('50');
    expect(line.said('line-step')).toContain('الممكن بالمواد المتاحة 60 حصة');
    expect(line.items()).toEqual(['أرز', 'بهارات']);
    expect([line.field('المستهلك', 'أرز')!.value, line.field('الهدر', 'أرز')!.value]).toEqual(['5', '0']);
    expect(line.said('line-step')).toContain('المخطط 5 كجم · المتاح 8 كجم');
    expect(line.field('سبب الفرق (مطلوب)', 'أرز')).toBeNull();
  });

  it('a cook finishes exactly as planned in two clicks, with no window on top', async () => {
    const line = await openLine({ ...inProduction, held: COOK });
    await line.click('line-main');
    expect(writes(line.w)).toEqual([]);
    expect(line.main()).toBe('تأكيد: أُنتجت 50 حصة');
    expect(line.said('line-finish-check')).toContain('أرز');
    expect(line.dialogs()).toBe(1);

    Object.assign(line.w, { status: 'Produced', runCount: 1, batch: { remaining: 50, inWarehouse: 0 } });
    await line.click('line-main');
    expect(writes(line.w).map((c) => [c.url, c.body])).toEqual([
      [
        FINISH,
        {
          servings: 50,
          ingredients: [
            { itemId: 'i1', consumed: 5, wasted: 0, varianceReason: null },
            { itemId: 'i2', consumed: 0.5, wasted: 0, varianceReason: null },
          ],
          notes: null,
        },
      ],
    ]);
    expect([line.step(), line.main()]).toEqual(['done', 'صرف']);
    expect(line.said('line-batch')).toContain('KMB_0001');
  });

  it('a double click asks for the confirmation and does not give it', async () => {
    const line = await openLine(inProduction);
    const button = () => line.byId('line-main')!.querySelector('button')!;
    button().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await line.settle();
    button().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    await line.settle();
    expect(line.main()).toBe('تأكيد: أُنتجت 50 حصة');
    expect(writes(line.w)).toEqual([]);
  });

  it('«تعديل» goes back to the rows, and so does leaving «الآن»', async () => {
    const line = await openLine(inProduction);
    await line.type('الهدر', '0.2', 'أرز');
    await line.click('line-main');
    await line.click('line-main-back');
    expect(line.main()).toBe('إنهاء الإنتاج');
    expect(line.field('الهدر', 'أرز')!.value).toBe('0.2');
    await line.click('line-main');
    line.el.querySelector<HTMLElement>('[data-inner-tab-id="log"]')!.click();
    await line.settle();
    line.el.querySelector<HTMLElement>('[data-inner-tab-id="now"]')!.click();
    await line.settle();
    expect(line.main()).toBe('إنهاء الإنتاج');
    expect(writes(line.w)).toEqual([]);
  });

  it('other servings plan the rows again, and keep what was typed', async () => {
    const line = await openLine(inProduction);
    await line.type('المستهلك', '3.9', 'أرز');
    await line.type('عدد الحصص المنتجة', '40');
    expect(line.said('line-step')).toContain('المخطط 4 كجم');
    expect(line.field('المستهلك', 'أرز')!.value).toBe('3.9');
    expect(line.field('المستهلك', 'بهارات')!.value).toBe('0.4');
    await line.click('line-main');
    expect(line.main()).toBe('تأكيد: أُنتجت 40 حصة');
    expect(line.said('line-step')).toContain('المخطط 50');
  });

  it('a material more than 10% off its plan asks why in its own row, and is refused without it', async () => {
    const line = await openLine(inProduction);
    await line.type('المستهلك', '5.5', 'أرز');
    expect(line.field('سبب الفرق (مطلوب)', 'أرز')).toBeNull();
    await line.type('المستهلك', '5.501', 'أرز');
    expect(line.field('سبب الفرق (مطلوب)', 'بهارات')).toBeNull();
    await line.type('سبب الفرق (مطلوب)', '  ', 'أرز');
    await line.click('line-main');
    expect(line.main()).toBe('إنهاء الإنتاج');
    expect(line.refusal('سبب الفرق (مطلوب)', 'أرز')).toBe('اكتب سبب الفرق في «أرز».');
    expect(document.activeElement).toBe(line.field('سبب الفرق (مطلوب)', 'أرز'));

    await line.type('سبب الفرق (مطلوب)', 'احترق بعضه', 'أرز');
    await line.click('line-main');
    expect(line.said('line-finish-check')).toContain('احترق بعضه');
    await line.click('line-main');
    expect(writes(line.w)).toMatchObject([{ body: { ingredients: [{ consumed: 5.501, varianceReason: 'احترق بعضه' }, { varianceReason: null }] } }]);
  });

  it('more servings than the materials allow are refused with the greatest number possible', async () => {
    const line = await openLine(inProduction);
    await line.type('عدد الحصص المنتجة', '61');
    await line.click('line-main');
    expect(line.refusal('عدد الحصص المنتجة')).toBe('أقصى ما يمكن إنتاجه مما هو متاح 60 حصة.');
    expect(line.main()).toBe('إنهاء الإنتاج');
  });

  it('reads the limit again when pressed, so materials that came in since never block it', async () => {
    const line = await openLine({ ...inProduction, max: 45 });
    line.w.max = 50;
    await line.click('line-main');
    expect(line.main()).toBe('تأكيد: أُنتجت 50 حصة');
  });

  it.each([
    ['عدد الحصص المنتجة', undefined, '2.5', 'عدد الحصص يجب أن يكون عددًا صحيحًا أكبر من صفر.'],
    ['عدد الحصص المنتجة', undefined, '', 'عدد الحصص يجب أن يكون عددًا صحيحًا أكبر من صفر.'],
    ['المستهلك', 'أرز', '', 'اكتب ما استُهلك من «أرز»، أو صفرًا.'],
    ['الهدر', 'أرز', '-1', 'الكمية لا تكون سالبة.'],
    ['الهدر', 'أرز', '0.0001', 'الكمية بثلاثة أرقام عشرية على الأكثر.'],
    ['الهدر', 'أرز', '4', 'لا يكفي «أرز»: المستهلك والهدر 9، والمتاح 8.'],
  ])('«%s» %s of «%s» is refused in words', async (label, item, value, says) => {
    const line = await openLine(inProduction);
    await line.type(label, value, item);
    await line.click('line-main');
    expect(line.refusal(label, item)).toBe(says);
    expect(line.main()).toBe('إنهاء الإنتاج');
  });

  it('the server\'s refusal shows in its words, over the rows as they were typed', async () => {
    const line = await openLine({ ...inProduction, refuse: { [`POST ${FINISH}`]: 'أقصى ما يمكن إنتاجه مما هو متاح 40 حصة.' } });
    await line.type('الهدر', '0.2', 'أرز');
    await line.click('line-main');
    line.w.max = 40;
    await line.click('line-main');
    expect(line.el.querySelector('[role="alert"]')!.textContent).toContain('أقصى ما يمكن إنتاجه مما هو متاح 40 حصة.');
    expect(line.main()).toBe('إنهاء الإنتاج');
    expect(line.field('الهدر', 'أرز')!.value).toBe('0.2');
    expect(line.said('line-step')).toContain('الممكن بالمواد المتاحة 40 حصة');
  });

  it('says so when the quantities cannot be read, and can try again', async () => {
    const line = await openLine({ ...inProduction, refuse: { [`GET ${PREVIEW}`]: 'تعذّر الحساب.' } });
    expect(line.said('line-step')).toContain('تعذّر الحساب.');
    line.w.refuse = {};
    await line.click('load-retry');
    expect(line.items()).toEqual(['أرز', 'بهارات']);
  });

  it('a card\'s «إنهاء الإنتاج» opens the line on the filled rows, and presses nothing', async () => {
    const line = await openLine(inProduction, { startAction: 'finish' });
    expect(line.main()).toBe('إنهاء الإنتاج');
    expect(line.items()).toEqual(['أرز', 'بهارات']);
  });

  it('who may not produce sees where the line stands, without a form', async () => {
    const line = await openLine({ ...inProduction, held: ['Kitchen.Production.View'] });
    expect(line.said('line-step')).toContain('الإنتاج جارٍ');
    expect(line.items()).toEqual([]);
    expect(line.w.calls.map((c) => c.url)).not.toContain(PREVIEW);
  });

  it('fits a phone: number keyboards in the rows, and the button at the bottom of the whole screen', async () => {
    const real = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    try {
      const line = await openLine({ ...inProduction, held: COOK });
      expect(line.field('المستهلك', 'أرز')!.type).toBe('number');
      await line.click('line-main');
      expect(line.el.querySelector('.ams-drawer--full .ams-drawer__foot [data-testid="line-main"]')!.textContent).toContain('تأكيد');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: real });
    }
  });
});
