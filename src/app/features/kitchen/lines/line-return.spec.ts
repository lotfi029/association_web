import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COOK, openLine, writes } from './line.fixture';

const RETURN = '/api/kitchen/production-lines/l1/return-leftover';

/** association_docs#92: «إرجاع للمخزن» inside «الآن», and «صرف» for what the line made. */
describe('returning what is left, and handing out, in «الآن»', () => {
  afterEach(() => TestBed.resetTestingModule());
  const left = { status: 'Produced', runCount: 1, retained: 2, batch: { remaining: 50, inWarehouse: 0 } };

  it('a cook returns what is left in one click, in rows filled with it', async () => {
    const line = await openLine({ ...left, held: COOK });
    expect(line.main()).toBe('إرجاع للمخزن');
    expect(line.items()).toEqual(['أرز']);
    expect(line.said('line-step')).toContain('متبقٍ 2 كجم');
    expect(line.field('يُرجع', 'أرز')!.value).toBe('2');
    line.w.retained = 0;
    await line.click('line-main');
    expect(writes(line.w).map((c) => [c.url, c.body])).toEqual([[RETURN, { items: [{ itemId: 'i1', qty: 2 }] }]]);
    expect(line.dialogs()).toBe(1);
    expect([line.step(), line.main()]).toEqual(['done', 'صرف']);
  });

  it('a smaller quantity is allowed, and the rest stays to return', async () => {
    const line = await openLine(left);
    await line.type('يُرجع', '0.5', 'أرز');
    line.w.retained = 1.5;
    await line.click('line-main');
    expect(writes(line.w)).toMatchObject([{ body: { items: [{ itemId: 'i1', qty: 0.5 }] } }]);
    expect(line.main()).toBe('إرجاع للمخزن');
    expect(line.field('يُرجع', 'أرز')!.value).toBe('1.5');
  });

  it.each([
    ['2.5', 'كمية «أرز» بين صفر و2.'],
    ['-1', 'كمية «أرز» بين صفر و2.'],
    ['', 'أدخل كمية صنف واحد على الأقل.'],
    ['0', 'أدخل كمية صنف واحد على الأقل.'],
  ])('«%s» is refused in words', async (value, says) => {
    const line = await openLine(left);
    await line.type('يُرجع', value, 'أرز');
    await line.click('line-main');
    expect(line.refusal('يُرجع', 'أرز')).toBe(says);
    expect(writes(line.w)).toEqual([]);
  });

  it('the server\'s refusal shows in its words, and what was typed stays', async () => {
    const line = await openLine({ ...left, refuse: { [`POST ${RETURN}`]: 'أقصى ما يمكن إرجاعه من أرز هو 1.' } });
    await line.type('يُرجع', '1.5', 'أرز');
    await line.click('line-main');
    expect(line.el.querySelector('[role="alert"]')!.textContent).toContain('أقصى ما يمكن إرجاعه من أرز هو 1.');
    expect(line.field('يُرجع', 'أرز')!.value).toBe('1.5');
  });

  it('a card\'s «إرجاع للمخزن» opens the line on the filled rows, and returns nothing by itself', async () => {
    const line = await openLine(left, { startAction: 'return-leftover' });
    expect(line.items()).toEqual(['أرز']);
    expect(writes(line.w)).toEqual([]);
  });

  it('who may not produce sees what is left, without a form', async () => {
    const line = await openLine({ ...left, held: ['Kitchen.Production.View'] });
    expect(line.said('line-step')).toContain('أرز');
    expect(line.said('line-step')).toContain('متبقٍ 2 كجم');
    expect([line.field('يُرجع', 'أرز'), line.main(), line.byId('line-hand-out')]).toEqual([null, null, null]);
  });

  describe('«صرف»', () => {
    const query = { tab: 'distributions', new: '1', meal: 'm1' };
    const spy = () => vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    it('is offered beside the new batch while materials wait to be returned', async () => {
      const line = await openLine(left);
      expect(line.said('line-batch')).toContain('بقي 50 من 50');
      const navigate = spy();
      await line.click('line-hand-out');
      expect(navigate).toHaveBeenCalledWith(['/kitchen/meals'], { queryParams: { ...query, batch: 'b1' } });
    });

    it('opens the hand-out on the batch that expires first of those with meals left', async () => {
      const line = await openLine({
        ...left,
        retained: 0,
        otherBatches: [
          { id: 'late', remaining: 9, useByUtc: '2026-12-30T09:00:00Z' },
          { id: 'empty', remaining: 0, useByUtc: '2026-12-20T09:00:00Z' },
          { id: 'soon', remaining: 3, useByUtc: '2026-12-23T09:00:00Z' },
        ],
      });
      const navigate = spy();
      expect(line.byId('line-hand-out')).toBeNull();
      await line.click('line-main');
      expect(navigate).toHaveBeenCalledWith(['/kitchen/meals'], { queryParams: { ...query, batch: 'soon' } });
    });
  });
});
