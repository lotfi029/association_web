import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { COOK, type LineWorld, openLine } from './line.fixture';

const STOCK = 'Kitchen.Stock.View';
const HAND_OUTS = 'Kitchen.MealDistributions.View';
const without = (...gone: string[]) => COOK.filter((p) => !gone.includes(p));

/** A number leads to another screen, and a button to another tab, only for who may open it there. */
describe('the line\'s ways into other screens', () => {
  afterEach(() => TestBed.resetTestingModule());
  const made: Partial<LineWorld> = { status: 'Produced', runCount: 1, batch: { remaining: 50, inWarehouse: 0 } };
  const links = (line: Awaited<ReturnType<typeof openLine>>, to: string) => [...line.el.querySelectorAll(`a[href*="${to}"]`)].map((a) => a.textContent!.trim());

  it('the batch in «الآن» is text without the read of the batches', async () => {
    const cook = await openLine({ ...made, held: COOK });
    expect(cook.byId('line-batch')!.getAttribute('href')).toContain('tab=batches');
    TestBed.resetTestingModule();
    const line = await openLine({ ...made, held: without(STOCK) });
    expect(line.said('line-batch')).toContain('KMB_0001');
    expect(line.said('line-batch')).toContain('بقي 50 من 50');
    expect(links(line, 'tab=batches')).toEqual([]);
  });

  it('so are the batches and the run of «الإنتاج والسجل»', async () => {
    const at = { tab: 'log', run: 'r1' };
    const cook = await openLine({ ...made, held: COOK }, at);
    expect(links(cook, 'tab=batches').filter((t) => t === 'KMB_0001').length).toBeGreaterThanOrEqual(2);
    TestBed.resetTestingModule();
    const line = await openLine({ ...made, held: without(STOCK) }, at);
    expect(line.said('line-batches')).toContain('KMB_0001');
    expect(line.said('line-run')).toContain('KMB_0001');
    expect(links(line, 'tab=batches')).toEqual([]);
  });

  it.each([
    ['nothing of the requests', [], 0],
    ['the read of the requests', ['Kitchen.MaterialRequests.View'], 1],
    ['the read of the deliveries', ['Kitchen.Deliveries.View'], 1],
  ])('a material request, with %s', async (_, more, count) => {
    const line = await openLine({ status: 'AwaitingMaterials', orders: [{ id: 'po1', number: 'PO_1', status: 'InProgress' }], held: [...COOK, ...more] }, { tab: 'materials' });
    expect(line.said('line-material-requests')).toContain('KMR_1');
    expect(links(line, 'tab=material-requests')).toHaveLength(count);
  });

  it('«صرف» is not there for who may not open the hand-outs', async () => {
    const done = await openLine({ ...made, held: without(HAND_OUTS) });
    expect([done.step(), done.main()]).toEqual(['done', null]);
    TestBed.resetTestingModule();
    const left = await openLine({ ...made, retained: 2, held: without(HAND_OUTS) });
    expect([left.step(), left.byId('line-hand-out')]).toEqual(['return', null]);
  });
});
