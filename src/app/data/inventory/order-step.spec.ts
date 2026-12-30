import { describe, expect, it } from 'vitest';
import { lateDraftsFirst, orderIsLate, orderStep } from './order-step';

const TODAY = '2026-12-29';

describe('orderIsLate: the API says it, by the rule its notifications go by', () => {
  it.each([[true, true], [false, false], [undefined, false]])('isLate %s: %s', (isLate, late) => {
    expect(orderIsLate({ isLate })).toBe(late); // an API from before it marks nothing
  });
});

describe('orderStep: what an order waits for, and the button that does it', () => {
  const ALL = { confirm: true, edit: true, receive: true };
  const order = (over: object = {}) => ({ status: 'Draft', supplierId: 's1', lineCount: 2, requestedDeliveryDate: null, ...over }) as Parameters<typeof orderStep>[0];

  it.each([
    ['a draft that is ready', order(), { do: 'confirm', label: 'تأكيد الأمر', waitsFor: null }],
    ['a draft with no supplier', order({ supplierId: null }), { do: 'complete', label: 'إكمال البيانات', waitsFor: 'اختر المورد' }],
    ['a draft with no items', order({ lineCount: 0 }), { do: 'complete', label: 'إكمال البيانات', waitsFor: 'أضف الأصناف' }],
    ['a confirmed order', order({ status: 'InProgress' }), { do: 'receive', label: 'استلام', waitsFor: null }],
    ['an order received in part', order({ status: 'PartiallyReceived' }), { do: 'receive', label: 'استلام', waitsFor: null }],
    ['a received order', order({ status: 'Received' }), null],
    ['an order closed short', order({ status: 'ClosedShort' }), null],
    ['a cancelled order', order({ status: 'Cancelled' }), null],
  ])('%s', (_, o, step) => {
    expect(orderStep(o, ALL, TODAY)).toEqual(step);
  });

  it('gives no button for what the person may not do, and still says what a draft lacks', () => {
    const NONE = { confirm: false, edit: false, receive: false };
    expect(orderStep(order(), NONE, TODAY)).toBeNull();
    expect(orderStep(order({ status: 'InProgress' }), NONE, TODAY)).toBeNull();
    expect(orderStep(order({ supplierId: null }), NONE, TODAY)).toEqual({ do: null, label: null, waitsFor: 'اختر المورد' });
  });

  describe('a draft whose day has passed', () => {
    const late = (over: object = {}) => order({ requestedDeliveryDate: '2026-12-28', ...over });
    const SAYS = 'فات موعده ولم يُؤكَّد';

    it('says so beside the same button', () => {
      expect(orderStep(late(), ALL, TODAY)).toEqual({ do: 'confirm', label: 'تأكيد الأمر', waitsFor: SAYS });
      expect(orderStep(order({ requestedDeliveryDate: TODAY }), ALL, TODAY)?.waitsFor).toBeNull(); // its last day
    });

    it('still names what it lacks, which has to come first', () => {
      expect(orderStep(late({ supplierId: null }), ALL, TODAY)).toEqual({ do: 'complete', label: 'إكمال البيانات', waitsFor: `${SAYS} · اختر المورد` });
    });

    it('says so to a person who may not confirm it, with no button', () => {
      expect(orderStep(late(), { confirm: false, edit: false, receive: false }, TODAY)).toEqual({ do: null, label: null, waitsFor: SAYS });
    });
  });
});

describe('lateDraftsFirst', () => {
  it('puts the drafts whose day has passed first, the longest late at the top, and leaves the others in their order', () => {
    const draft = (id: string, requestedDeliveryDate: string | null) => ({ id, status: 'Draft' as const, requestedDeliveryDate });
    const drafts = [draft('new', null), draft('soon', '2027-01-02'), draft('late', '2026-12-20'), draft('today', TODAY), draft('later', '2026-11-01')];
    expect(lateDraftsFirst(drafts, TODAY).map((d) => d.id)).toEqual(['later', 'late', 'new', 'soon', 'today']);
  });
});
