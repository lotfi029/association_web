import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type LineWorld, openLine } from './line.fixture';

const L1 = '/api/kitchen/production-lines/l1';
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? null;

/** The window is moved from `l1` to `l2` while a call of `l1` is on its way: its answer changes nothing on `l2`. */
describe('an answer that comes after another line was opened', () => {
  let late: Subject<void>;
  beforeEach(() => {
    localStorage.clear();
    late = new Subject();
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(world: Partial<LineWorld>, inputs: Record<string, unknown> = {}) {
    const line = await openLine(world, inputs);
    const alerts = () => [...line.el.querySelectorAll('[role="alert"]')].map(text);
    const choose = async (action: string) => {
      line.byId('line-more')!.click();
      await line.settle();
      line.el.querySelector<HTMLElement>(`[data-action-id="${action}"]`)!.click();
      await line.settle();
    };
    const answer = async () => {
      late.next();
      await line.settle();
    };
    const mainButton = () => line.byId('line-main')!.querySelector('button')!;
    return { ...line, alerts, choose, answer, mainButton };
  }

  it('a refused step is not said on it, and its button is free meanwhile', async () => {
    const line = await open({ hold: { [`POST ${L1}/start`]: late }, refuse: { [`POST ${L1}/start`]: 'المواد لا تكفي.' } });
    await line.click('line-main');
    expect(line.mainButton().disabled).toBe(true);
    await line.show('l2');
    expect(line.mainButton().disabled).toBe(false);
    await line.answer();
    expect(line.alerts()).toEqual([]);
  });

  it('a refused step is said on its own line', async () => {
    const line = await open({ hold: { [`POST ${L1}/start`]: late }, refuse: { [`POST ${L1}/start`]: 'المواد لا تكفي.' } });
    await line.click('line-main');
    await line.answer();
    expect(line.alerts()).toEqual(['المواد لا تكفي.']);
  });

  it('a refused finish does not take back the confirmation asked on it', async () => {
    const line = await open({ status: 'InProduction', hold: { [`POST ${L1}/finish`]: late }, refuse: { [`POST ${L1}/finish`]: 'المواد لا تكفي.' } });
    await line.click('line-main');
    await line.click('line-main');
    await line.show('l2');
    await line.click('line-main');
    expect(line.main()).toContain('تأكيد');
    await line.answer();
    expect(line.main()).toContain('تأكيد');
    expect(line.alerts()).toEqual([]);
  });

  it('saved data does not close the form open on it', async () => {
    const line = await open({ hold: { [`PUT ${L1}/name`]: late } });
    const name = () => line.byId('line-data')!.querySelector('input')!;
    const type = async (value: string) => {
      name().value = value;
      name().dispatchEvent(new Event('input'));
      await line.settle();
    };
    await line.choose('edit');
    await type('إفطار المسجد');
    await line.click('line-data-save');
    await line.show('l2');
    await line.choose('edit');
    await type('عشاء');
    await line.answer();
    expect(line.byId('line-data-save')).not.toBeNull();
    expect(name().value).toBe('عشاء');
  });

  it('a move of meals does not close the move open on it', async () => {
    const line = await open({ status: 'Produced', runCount: 1, batch: { remaining: 7, inWarehouse: 0 }, hold: { [`POST ${L1}/meals/to-warehouse`]: late }, read: { '/api/kitchen/lookups/warehouses': () => [{ id: 'wh1', code: 'W1', nameAr: 'المخزن الرئيسي', isActive: true, fundId: null }] } });
    await line.choose('meals-out');
    const warehouse = line.byId('line-move')!.querySelector('select')!;
    warehouse.value = 'wh1';
    warehouse.dispatchEvent(new Event('change'));
    await line.settle();
    await line.click('line-move-save');
    expect(line.w.calls.filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', url: `${L1}/meals/to-warehouse`, body: { quantity: 7, warehouseId: 'wh1', notes: null } }]);
    await line.show('l2');
    await line.choose('meals-out');
    await line.answer();
    expect(line.byId('line-move')).not.toBeNull();
  });

  it('the reason asked for cancelling the first is not left open on it', async () => {
    const line = await open({});
    await line.choose('cancel');
    expect(line.dialogs()).toBe(2);
    await line.show('l2');
    expect(line.dialogs()).toBe(1);
  });
});
