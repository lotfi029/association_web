import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { LendingDetail } from '@data/inventory/models/lending.model';
import { dateInputText, plainText } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { day, detail, device, LENDINGS, loan, Manage, openScreen, Refusal, View, type Answer } from './lending.fixture';
import { LendingPage } from './lending-page';
import { LendingNowTab } from './now-tab';

const LATE = loan(1);
const SOON = loan(2, { expectedReturnDate: day(3), isOverdue: false, isDueSoon: true });
const OPEN = loan(3, { periodType: 'Open', lentOn: day(-200), expectedReturnDate: null, isOverdue: false, isOpenFollowUp: true });

/** «المطلوب الآن» with one loan, after a press on its row's button. */
const pressed = async (d: LendingDetail, button: string, write: Answer = () => null, held?: readonly string[]) => {
  const answer: Answer = (req) => {
    if (req.method !== 'GET') return write(req);
    if (req.url === LENDINGS) return [d.lending];
    return req.url === `${LENDINGS}/${d.lending.id}` ? d : undefined;
  };
  const screen = await openScreen(LendingNowTab, { answer, held });
  await screen.press(button, screen.el.querySelector('tbody tr'));
  return screen;
};

/** The steps of a loan, each in one window; only the wire is faked. */
describe('«تمديد»', () => {
  it('starts 30 days after the old date, and is done with one more press', async () => {
    const { field, press, dialog, sent } = await pressed(detail(SOON), 'تمديد');
    expect(field('الموعد الجديد').value).toBe(dateInputText(day(33)));
    await press('تمديد', dialog());
    expect(sent('PUT').map((r) => [r.url, r.body])).toEqual([[`${LENDINGS}/${SOON.id}/period`, { changeType: 'Extend', newDate: day(33), reason: 'تمديد الإعارة' }]]);
    expect(dialog()).toBeNull();
  });

  it('starts 30 days after today for a loan that is late', async () => {
    const { field } = await pressed(detail(LATE), 'تمديد');
    expect(field('الموعد الجديد').value).toBe(dateInputText(day(30)));
  });

  it('takes another date, but not one that is no later than the old one', async () => {
    const { fill, press, dialog, sent, words } = await pressed(detail(SOON), 'تمديد');
    await fill('الموعد الجديد', dateInputText(day(3)));
    await press('تمديد', dialog());
    expect(sent('PUT')).toEqual([]);
    expect(words(dialog())).toContain(`اكتب موعدًا لا يسبق ${dateInputText(day(4))}.`);
    await fill('الموعد الجديد', dateInputText(day(10)));
    await press('تمديد', dialog());
    expect(sent('PUT').map((r) => r.body)).toMatchObject([{ changeType: 'Extend', newDate: day(10) }]);
  });

  it('can leave the loan open instead, with a reason and no date', async () => {
    const { press, fill, dialog, sent } = await pressed(detail(SOON), 'تمديد');
    await press('تحويل إلى مفتوحة', dialog());
    expect(dialog()!.textContent).not.toContain('الموعد الجديد');
    await press('تحويل إلى مفتوحة', dialog()!.querySelector('[data-testid="dialog-save"]'));
    expect(sent('PUT')).toEqual([]);
    expect(dialog()!.textContent).toContain('اكتب السبب.');
    await fill('السبب', 'علاج طويل');
    await press('تحويل إلى مفتوحة', dialog()!.querySelector('[data-testid="dialog-save"]'));
    expect(sent('PUT').map((r) => r.body)).toEqual([{ changeType: 'ToOpen', newDate: null, reason: 'علاج طويل' }]);
  });

  it('a loan with no date is given one', async () => {
    const { fill, press, dialog, sent } = await pressed(detail(OPEN), 'تحديد موعد');
    expect(dialog()!.textContent).not.toContain('تحويل إلى مفتوحة');
    await press('تحديد الموعد', dialog());
    expect(sent('PUT')).toEqual([]);
    await fill('الموعد الجديد', dateInputText(day(20)));
    await fill('السبب', 'اتفاق مع الأسرة');
    await press('تحديد الموعد', dialog());
    expect(sent('PUT').map((r) => r.body)).toEqual([{ changeType: 'SetEndDate', newDate: day(20), reason: 'اتفاق مع الأسرة' }]);
  });

  it('a refusal keeps the window and what was typed, with the words of the server', async () => {
    const { fill, field, press, dialog } = await pressed(detail(SOON), 'تمديد', () => new Refusal(409, 'لا يمكن تعديل مدة هذه الإعارة.'));
    await fill('السبب', 'علاج');
    await press('تمديد', dialog());
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('لا يمكن تعديل مدة هذه الإعارة.');
    expect(field('السبب').value).toBe('علاج');
  });
});

describe('«تسليم» of a draft', () => {
  /** The draft's own page, after a press on «تسليم». */
  const handing = async (required: boolean, over: Partial<LendingDetail> = {}, handOver: unknown = null) => {
    const draft = detail(loan(1, { status: 'Draft', isOverdue: false }), over);
    const answer: Answer = (req) => {
      if (req.method !== 'GET') return req.method === 'POST' ? { id: 'a1' } : handOver;
      if (req.url === `${LENDINGS}/period-default`) return { days: 90, dueSoonDays: 7, pledgeRequired: required };
      return req.url === `${LENDINGS}/${draft.lending.id}` ? draft : undefined;
    };
    const screen = await openScreen(LendingPage, { path: 'inventory/lending/:id', answer });
    await screen.press('تسليم');
    const writes = (): string[] => screen.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url.split('/').at(-1)}`);
    return { ...screen, writes };
  };

  it('is refused without the signed pledge when the setting requires it, and goes on once it is attached', async () => {
    const { dialog, press, attach, words, writes } = await handing(true);
    await press('تسليم', dialog());
    expect(words(dialog())).toContain('ارفع الإقرار الموقّع قبل التسليم.');
    expect(writes()).toEqual([]);
    await attach('pledge.pdf');
    await press('تسليم', dialog());
    expect(writes()).toEqual(['POST attachments', 'PUT handover']);
    expect(dialog()).toBeNull();
  });

  it('needs no pledge when the setting does not ask for it', async () => {
    const { dialog, press, writes, words } = await handing(false);
    expect(words(dialog())).toContain('اختياري');
    await press('تسليم', dialog());
    expect(writes()).toEqual(['PUT handover']);
  });

  it('a pledge that is attached already is enough', async () => {
    const { dialog, press, writes, words } = await handing(true, { pledgeAttachmentId: 'a0' });
    expect(words(dialog())).toContain('الإقرار الموقّع مرفق.');
    await press('تسليم', dialog());
    expect(writes()).toEqual(['PUT handover']);
  });

  it('a refused hand-over keeps the window, and the next press does not send the paper again', async () => {
    const { dialog, press, attach, words, writes } = await handing(true, {}, new Refusal(409, 'الجهاز لم يعد متاحًا.'));
    await attach('pledge.pdf');
    await press('تسليم', dialog());
    expect(words(dialog()!.querySelector('[role="alert"]'))).toContain('الجهاز لم يعد متاحًا.');
    await press('تسليم', dialog());
    expect(writes()).toEqual(['POST attachments', 'PUT handover', 'PUT handover']);
  });
});

it('cancelling a draft asks why', async () => {
  const draft = detail(loan(1, { status: 'Draft', isOverdue: false }));
  const { press, dialog, words, fill, sent } = await openScreen(LendingPage, { path: 'inventory/lending/:id', answer: (req) => (req.method === 'GET' ? draft : null) });
  await press('إلغاء المسودة');
  await press('إلغاء المسودة', dialog());
  expect(words(dialog())).toContain('اكتب سبب الإلغاء.');
  expect(sent('PUT')).toEqual([]);
  await fill('سبب الإلغاء', 'لم تحضر الأسرة');
  await press('إلغاء المسودة', dialog());
  expect(sent('PUT').map((r) => [r.url, r.body])).toEqual([[`${LENDINGS}/${draft.lending.id}/cancel`, { reason: 'لم تحضر الأسرة' }]]);
});

describe('«إرجاع»', () => {
  const TWO = detail(loan(1, { unitCount: 2, openUnitCount: 2 }), { items: [device(1), device(2, { conditionOut: 'New', conditionOutAr: 'جديد' })] });
  const made = (over: object = {}): Answer => () => ({ id: 'r1', number: 'LRT_000001', lendingStatus: 'PartiallyReturned', retirementRequestId: null, retirementNumber: null, ...over });
  const parts = (dialog: HTMLElement | null): HTMLElement[] => [...dialog!.querySelectorAll('fieldset')];

  it('takes back some of the devices, each with its condition; the rest stay with the family', async () => {
    const { dialog, field, fill, press, sent, settle, words } = await pressed(TWO, 'إرجاع', made());
    const [first, second] = parts(dialog());
    // The number is under the name, never run into it.
    expect(words(first.querySelector('strong'))).toBe('كرسي متحرك');
    expect(words(first.querySelector('.under'))).toBe('AST_000001 · سُلِّم بحالة: جيد');
    expect(field('الحالة', second).value).toBe('New');
    field('كرسي متحرك', first).click();
    await settle();
    expect(words(first)).toContain('يبقى لدى الأسرة');
    await fill('الحالة', 'Fair', second);
    await fill('إلى أين', 'ToMaintenance', second);
    await press('إرجاع', dialog());
    expect(sent('POST').map((r) => [r.url, r.body])).toEqual([
      [`${LENDINGS}/${TWO.lending.id}/returns`, { returnedOn: day(0), returnedByName: 'مستلم 1', warehouseId: 'w1', notes: null, lines: [{ lendingItemId: 'line2', conditionIn: 'Fair', outcome: 'ToMaintenance', note: null }] }],
    ]);
    expect(dialog()).toBeNull();
  });

  it.each(['ToRetirement', 'Lost'])('a device that comes back as %s says before the press that its retirement request opens by itself, and then its number', async (outcome) => {
    const { dialog, fill, press, words } = await pressed(TWO, 'إرجاع', made({ retirementRequestId: 'q1', retirementNumber: 'RTR_000007' }));
    expect(words(dialog())).not.toContain('طلب تكهين');
    await fill('إلى أين', outcome, parts(dialog())[0]);
    expect(words(dialog())).toContain('يُنشأ طلب تكهين');
    await press('إرجاع', dialog());
    const [message] = TestBed.inject(ToastBus).messages();
    expect(plainText(message.text)).toContain('RTR_000007');
    // Who may not see the requests gets no way to a page that would refuse them.
    expect(message.action).toBeUndefined();
  });

  it('the request opens from the message, for who may see the requests', async () => {
    const { dialog, fill, press, settle } = await pressed(TWO, 'إرجاع', made({ retirementRequestId: 'q1', retirementNumber: 'RTR_000007' }), [View, Manage, InventoryPermissions.Retirement.Request]);
    await fill('إلى أين', 'Lost', parts(dialog())[0]);
    await press('إرجاع', dialog());
    TestBed.inject(ToastBus).messages()[0].action!.run();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/inventory/lending?tab=retirement&open=q1');
  });

  it('no answer at all says that it may be done, and the sentence comes into sight', async () => {
    const seen: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this.textContent!.trim());
    };
    const { press, dialog, settle } = await pressed(TWO, 'إرجاع', () => new Refusal(0, 'x'));
    seen.length = 0;
    await press('إرجاع', dialog());
    // The sentence is brought into sight after the render that follows the failed call: on a slow machine that render can come
    // later than the turns one press waits, so wait for it and not for a number of turns.
    for (let i = 0; i < 50 && !seen.length; i++) await settle();
    expect(seen).toEqual(['انقطع الاتصال قبل وصول الرد، وقد يكون الإجراء تم. راجع حالته قبل المحاولة مرة أخرى.']);
  });

  it('says what is missing beside its field, and sends nothing', async () => {
    // The loan left a warehouse this person does not work in: it is not chosen for them.
    const { dialog, field, fill, press, sent, settle, words } = await pressed(detail(loan(1, { warehouseId: 'other' })), 'إرجاع', made());
    expect(field('إلى مخزن').value).toBe('');
    field('كرسي متحرك').click();
    await settle();
    await fill('اسم من أعاد الأجهزة', ' ');
    await fill('تاريخ الإرجاع', '');
    await press('إرجاع', dialog());
    for (const text of ['حدد جهازًا واحدًا على الأقل.', 'اكتب اسم من أعاد الأجهزة.', 'اختر المخزن.', 'اكتب تاريخ الإرجاع.']) expect(words(dialog())).toContain(text);
    expect(sent('POST')).toEqual([]);
  });
});
