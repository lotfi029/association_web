import { describe, expect, it } from 'vitest';
import { extraActions, extraHistoryNote } from './kit-extra-drawer';
import { reduceBounds, reduceQuantityError } from './reduce-dialog';

const all = () => true;
const holder = (...p: string[]) => (x: string) => p.includes(x);

describe('extra drawer actions (KXW-3, W7)', () => {
  it('approve/reject need Extras.Approve, PendingApproval and canApprove', () => {
    expect(extraActions({ status: 'PendingApproval', canApprove: true }, all, null)).toMatchObject({ approve: true, reject: true, ownRequest: false });
    expect(extraActions({ status: 'Approved', canApprove: true }, all, true)).toMatchObject({ approve: false, reject: false });
    expect(extraActions({ status: 'PendingApproval', canApprove: true }, holder('Kitchen.Extras.View'), null)).toMatchObject({ approve: false, reject: false });
  });

  it('SoD: the requester sees «طلبتها أنت» and no approve/reject', () => {
    expect(extraActions({ status: 'PendingApproval', canApprove: false }, all, null)).toMatchObject({ approve: false, reject: false, ownRequest: true });
  });

  it('cancel on PendingApproval or Approved; reduce only Approved with the order open', () => {
    const cancel = holder('Kitchen.Extras.Cancel');
    expect(extraActions({ status: 'PendingApproval', canApprove: false }, cancel, null)).toMatchObject({ cancel: true, reduce: false, ownRequest: false });
    expect(extraActions({ status: 'Approved', canApprove: false }, cancel, true)).toMatchObject({ cancel: true, reduce: true });
    expect(extraActions({ status: 'Approved', canApprove: false }, cancel, false)).toMatchObject({ reduce: false });
    expect(extraActions({ status: 'Approved', canApprove: false }, cancel, null)).toMatchObject({ reduce: false });
    expect(extraActions({ status: 'Rejected', canApprove: false }, cancel, true)).toMatchObject({ cancel: false, reduce: false });
  });
});

describe('reduce dialog (W10, K2)', () => {
  it('the range is reduceMinimum … quantity − step', () => {
    expect(reduceBounds(4, 2, false)).toEqual({ minimum: 2, maximum: 3, step: 1 });
    expect(reduceBounds(2, 0.5, true)).toEqual({ minimum: 0.5, maximum: 1.999, step: 0.001 });
  });

  it('checks the range and the step before any request, «بين X و Y»', () => {
    const b = reduceBounds(4, 2, false);
    expect(reduceQuantityError(1, b)).toBe('يجب أن تكون الكمية الجديدة بين 2 و 3.');
    expect(reduceQuantityError(4, b)).toBe('يجب أن تكون الكمية الجديدة بين 2 و 3.');
    expect(reduceQuantityError(2.5, b)).toContain('لا تقبل الكسور');
    expect(reduceQuantityError(3, b)).toBeNull();
    expect(reduceQuantityError(null, b)).toBeNull();
  });
});

describe('extra history notes', () => {
  it('maps the one stored key, shows Arabic notes as they are', () => {
    expect(extraHistoryNote('created')).toBe('أُنشئ الطلب');
    expect(extraHistoryNote('عولج إلغاء الشراء بالتخفيض')).toBe('عولج إلغاء الشراء بالتخفيض');
    expect(extraHistoryNote(null)).toBeNull();
  });
});
