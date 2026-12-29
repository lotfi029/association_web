import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it } from 'vitest';
import type { LendableUnitDetail, UnitEventItem } from '@data/inventory/models/lending.model';
import { formatDateOnly, plainText } from '@util/date';
import { DEVICES, event, lent, Retire, unit, unitDetail } from './device.fixture';
import { DevicePage } from './device-page';
import { day, id, Manage, openScreen, Refusal, View, type Answer } from './lending.fixture';

const PAGE = 'inventory/lending/devices/:id';
const HERE = `${DEVICES}/${id(1)}`;
const dateText = (iso: string): string => plainText(formatDateOnly(iso));
const answering = (d: LendableUnitDetail, events: readonly UnitEventItem[] = []): Answer => (req) => (req.url === HERE ? d : req.url === `${HERE}/history` ? events : undefined);

/** One device on its own page; only the wire is faked. */
describe('a device', () => {
  it('on loan is named by its item, and says which family has it and until when', async () => {
    const { el, words } = await openScreen(DevicePage, { path: PAGE, answer: answering(unitDetail(lent(1, { memberNameAr: 'منى أحمد' }))) });
    expect(words(el.querySelector('h1'))).toBe('كرسي متحرك');
    const facts = words(el.querySelector('[data-testid="dev-facts"]'));
    for (const text of ['أسرة 1', 'منى أحمد', 'LND_000070', dateText(day(10)), 'SN-1', dateText(day(-400))]) expect(facts).toContain(text);
    expect(words(el)).toContain('جهاز AST_000001');
    expect(facts).not.toContain('المخزن');
  });

  it('in a warehouse says which one', async () => {
    const { el, words } = await openScreen(DevicePage, { path: PAGE, answer: answering(unitDetail(unit(1))) });
    expect(words(el.querySelector('[data-testid="dev-facts"]'))).toContain('المخزن المخزن الرئيسي');
  });

  it('has its history in a tab of its own, which the address keeps: every step, with the family it was with', async () => {
    const events = [
      event(1, 'Received', 'استلام', { documentNumber: 'PR-2026-0004' }),
      event(2, 'HandedOver', 'تسليم للأسرة', { statusAfter: 'OnLoan', familyId: 'f1', familyNameAr: 'أسرة 1', documentNumber: 'LND_000070', note: 'تسليم إلى خالد' }),
    ];
    const { el, press, calls, words } = await openScreen(DevicePage, { path: PAGE, answer: answering(unitDetail(lent(1)), events) });
    expect(calls.some((c) => c.url.endsWith('/history'))).toBe(false);
    await press('السجل');
    expect(TestBed.inject(Router).url).toBe(`/inventory/lending/devices/${id(1)}?at=log`);
    const steps = [...el.querySelectorAll('[data-testid="lnd-unit-history"] li')].map(words);
    expect(steps).toEqual([expect.stringMatching(/استلام.*PR-2026-0004.*متاح.*جيد/), expect.stringMatching(/تسليم للأسرة.*LND_000070.*معار.*أسرة 1.*تسليم إلى خالد/)]);
    expect(el.querySelector('[data-testid="dev-facts"]')).toBeNull();
  });

  const offers = async (d: LendableUnitDetail, held: readonly string[]): Promise<string[]> => {
    TestBed.resetTestingModule();
    const { el, words } = await openScreen(DevicePage, { path: PAGE, held, answer: answering(d) });
    const all = ['إلى الصيانة', 'انتهت الصيانة', 'تعديل الحالة الفنية', 'طلب تكهين', 'فتح طلب التكهين', 'عُثر عليه'];
    return [...el.querySelectorAll('button, a')].map(words).filter((name) => all.includes(name));
  };

  it('offers what its state allows, to who may do it', async () => {
    const both = [View, Manage, Retire];
    const repair = unitDetail(unit(1, { status: 'UnderMaintenance', statusAr: 'في الصيانة' }));
    const waits = unitDetail(unit(1, { status: 'PendingRetirement', statusAr: 'بانتظار التكهين' }), { retirementRequestId: id(9), retirementNumber: 'RTR_000009' });
    const retired = unit(1, { status: 'Retired', statusAr: 'مُكهَّن', warehouseId: null });
    expect(await offers(unitDetail(unit(1)), both)).toEqual(['إلى الصيانة', 'تعديل الحالة الفنية', 'طلب تكهين']);
    expect(await offers(repair, both)).toEqual(['انتهت الصيانة', 'تعديل الحالة الفنية', 'طلب تكهين']);
    expect(await offers(unitDetail(unit(1)), [View, Manage])).toEqual(['إلى الصيانة', 'تعديل الحالة الفنية']);
    expect(await offers(unitDetail(unit(1)), [View, Retire])).toEqual(['طلب تكهين']);
    expect(await offers(waits, both)).toEqual(['فتح طلب التكهين']);
    expect(await offers(waits, [View, Manage])).toEqual([]);
    expect(await offers(unitDetail(lent(1)), both)).toEqual([]);
    expect(await offers(unitDetail(retired, { canBeFound: true }), both)).toEqual(['عُثر عليه']);
    expect(await offers(unitDetail(retired), both)).toEqual([]);
    expect(await offers(unitDetail(unit(1)), [View])).toEqual([]);
  });

  /** A device whose form is answered with `said`; the read after it answers `after`. */
  const withForm = async (before: LendableUnitDetail, after: LendableUnitDetail, said: unknown = null) => {
    let done = false;
    const screen = await openScreen(DevicePage, {
      path: PAGE,
      answer: (req) => {
        if (req.method === 'GET') return answering(done ? after : before)(req);
        done = true;
        return said;
      },
    });
    const { dialog, settle } = screen;
    const field = (label: string): HTMLInputElement => {
      const found = [...dialog()!.querySelectorAll('label')].find((l) => l.textContent!.trim() === label);
      return document.getElementById(found!.getAttribute('for')!) as HTMLInputElement;
    };
    const type = async (label: string, value: string): Promise<void> => {
      const input = field(label);
      input.value = value;
      input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
      await settle();
    };
    return { ...screen, field, type, writes: () => screen.calls.filter((c) => c.method !== 'GET').map((c) => [`${c.method} ${c.url}`, c.body]) };
  };

  it('goes into maintenance with a note, and is read again', async () => {
    const after = unitDetail(unit(1, { status: 'UnderMaintenance', statusAr: 'في الصيانة' }));
    const { el, press, type, writes, dialog } = await withForm(unitDetail(unit(1)), after);
    await press('إلى الصيانة');
    expect(dialog()!.textContent).toContain('كرسي متحرك');
    await type('ملاحظة', 'عجلة مكسورة');
    await press('إلى الصيانة', dialog());
    expect(writes()).toEqual([[`PUT ${HERE}/maintenance`, { underMaintenance: true, note: 'عجلة مكسورة' }]]);
    expect(dialog()).toBeNull();
    expect(el.textContent).toContain('انتهت الصيانة');
  });

  it('its condition changes, from the one it has', async () => {
    const { press, type, field, writes, dialog } = await withForm(unitDetail(unit(1, { condition: 'Fair', conditionAr: 'مقبول' })), unitDetail(unit(1)));
    await press('تعديل الحالة الفنية');
    expect(field('الحالة الفنية').value).toBe('Fair');
    await type('الحالة الفنية', 'Poor');
    await type('ملاحظة', 'صدأ');
    await press('تعديل الحالة الفنية', dialog());
    expect(writes()).toEqual([[`PUT ${HERE}/condition`, { condition: 'Poor', note: 'صدأ' }]]);
  });

  it('that was lost comes back to a warehouse; a refusal keeps the form, with the words of the server', async () => {
    const lost = unitDetail(unit(1, { status: 'Retired', statusAr: 'مُكهَّن', warehouseId: null }), { canBeFound: true });
    const { press, type, field, writes, dialog } = await withForm(lost, lost, new Refusal(409, 'هذا الجهاز لم يُكهَّن لأنه مفقود.'));
    await press('عُثر عليه');
    expect(field('المخزن').value).toBe('w1');
    await type('الحالة الفنية', 'Damaged');
    await type('ملاحظة', 'وُجد عند الجيران');
    await press('عُثر عليه', dialog());
    expect(writes()).toEqual([[`POST ${HERE}/found`, { warehouseId: 'w1', condition: 'Damaged', note: 'وُجد عند الجيران' }]]);
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('هذا الجهاز لم يُكهَّن لأنه مفقود.');
    expect(field('ملاحظة').value).toBe('وُجد عند الجيران');
  });

  it('that is not there says so; one that could not be read offers another try', async () => {
    const gone = await openScreen(DevicePage, { path: PAGE, answer: () => new Refusal(404, 'x') });
    expect(gone.el.textContent).toContain('هذا الجهاز غير موجود أو خارج مخازنك.');
    TestBed.resetTestingModule();
    const failed = await openScreen(DevicePage, { path: PAGE, answer: () => new Refusal(500, 'x') });
    expect(failed.el.textContent).toContain('إعادة المحاولة');
  });
});
