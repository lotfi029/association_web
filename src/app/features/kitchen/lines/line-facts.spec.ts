import { describe, expect, it } from 'vitest';
import type { LineLeftover, MaterialRequestSummary, MealBatchSummary, ProductionLineSummary } from '@data/kitchen/models/kv2.model';
import { type LineReads, lineNeed, lineNext, wholeRead } from './line-facts';

const line = (status: string): ProductionLineSummary => ({ id: 'l1', status }) as ProductionLineSummary;
const request = (lineId: string, purchaseOrderStatus: string): MaterialRequestSummary =>
  ({ id: `q-${lineId}`, lineId, purchaseOrderId: 'po1', purchaseOrderNumber: 'PO_1', purchaseOrderStatus }) as MaterialRequestSummary;
const leftover = (lineId: string): LineLeftover => ({ lineId, items: [{ itemId: 'i1', qty: 2 }] }) as unknown as LineLeftover;
const batch = (lineId: string, remaining: number): MealBatchSummary => ({ lineId, remaining }) as MealBatchSummary;

const reads = (over: Partial<LineReads> = {}): LineReads => ({ requests: wholeRead([]), leftovers: wholeRead([]), batches: wholeRead([]), ...over });
const next = (status: string, over: Partial<LineReads> = {}) => {
  const now = lineNext(line(status), reads(over));
  return [now?.step ?? null, now?.action?.label ?? null];
};

describe('what a row of the list needs', () => {
  it.each([
    ['Draft', {}, 'activate', 'تفعيل'],
    ['AwaitingMaterials', {}, 'buy', 'شراء المواد'],
    ['AwaitingMaterials', { requests: wholeRead([request('l1', 'Pending')]) }, 'ordering', null],
    ['AwaitingMaterials', { requests: wholeRead([request('l1', 'Draft')]) }, 'start-order', 'بدء التنفيذ'],
    ['AwaitingMaterials', { requests: wholeRead([request('l1', 'InProgress')]) }, 'receive', 'استلام'],
    ['AwaitingMaterials', { requests: wholeRead([request('other', 'InProgress')]) }, 'buy', 'شراء المواد'],
    ['Ready', {}, 'start', 'بدء الإنتاج'],
    ['InProduction', {}, 'finish', 'إنهاء الإنتاج'],
    ['Produced', { leftovers: wholeRead([leftover('l1')]) }, 'return', 'إرجاع للمخزن'],
    ['Produced', { batches: wholeRead([batch('l1', 3), batch('other', 9)]) }, 'done', 'صرف'],
    ['Produced', { batches: wholeRead([batch('other', 9)]) }, 'done', null],
    ['Cancelled', {}, 'cancelled', null],
  ] as const)('%s %j → %s', (status, over, step, label) => {
    expect(next(status, over)).toEqual([step, label]);
  });

  it('a fact that was not read is never guessed', () => {
    expect(lineNext(line('AwaitingMaterials'), reads({ requests: null }))).toBeNull();
    expect(lineNext(line('Produced'), reads({ leftovers: null }))).toBeNull();
    expect(lineNext(line('Produced'), reads({ batches: null }))).toBeNull();
    // The other statuses need no fact but the status.
    const none = { requests: null, leftovers: null, batches: null };
    for (const status of ['Draft', 'Ready', 'InProduction', 'Cancelled']) expect(lineNext(line(status), none)).not.toBeNull();
    // What is left on the line comes first, whatever became of its meals.
    expect(next('Produced', { leftovers: wholeRead([leftover('l1')]), batches: null })).toEqual(['return', 'إرجاع للمخزن']);
  });

  it('a read that stopped at the API\'s 500 rows knows only the lines in it', () => {
    const full = Array.from({ length: 500 }, (_, i) => request(`x${i}`, 'InProgress'));
    expect(lineNext(line('AwaitingMaterials'), reads({ requests: wholeRead(full) }))).toBeNull();
    expect(next('AwaitingMaterials', { requests: wholeRead([...full.slice(1), request('l1', 'InProgress')]) })).toEqual(['receive', 'استلام']);
    // Two reads put together: each has its own limit.
    expect(next('AwaitingMaterials', { requests: wholeRead(full.slice(0, 300), full.slice(0, 300)) })).toEqual(['buy', 'شراء المواد']);
  });

  it('is said in words, and a line whose facts are not known says where it stands', () => {
    const said = (status: string, over: Partial<LineReads> = {}) => lineNeed(line(status), lineNext(line(status), reads(over)));
    expect(said('Ready')).toBe('المواد مكتملة');
    expect(said('Produced', { batches: wholeRead([batch('l1', 3)]) })).toBe('وجبات جاهزة للصرف');
    expect(said('Produced')).toBe('لا شيء');
    expect(said('AwaitingMaterials', { requests: null })).toBe('تنتظر المواد');
    expect(said('Produced', { leftovers: null })).toBe('اكتمل الإنتاج');
  });
});
