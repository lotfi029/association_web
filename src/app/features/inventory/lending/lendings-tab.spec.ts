import type { HttpRequest } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { formatDateOnly, plainText } from '@util/date';
import { day, detail, LENDINGS, loan, openScreen, Rows, View, type Answer } from './lending.fixture';
import { LendingLendingsTab } from './lendings-tab';

const OUT = [loan(1, { memberNameAr: 'منى أحمد' }), loan(2, { isOverdue: false, expectedReturnDate: day(60), status: 'PartiallyReturned', statusAr: 'مُعاد جزئيًا' })];
const DRAFT = loan(3, { status: 'Draft', statusAr: 'مسودة', isOverdue: false });
const DONE = loan(4, { status: 'Returned', statusAr: 'مُعاد', isOverdue: false, devices: [] });

const which = (req: HttpRequest<unknown>): readonly unknown[] => (req.params.get('open') === 'true' ? OUT : req.params.get('status') === 'Draft' ? [DRAFT] : [...OUT, DRAFT, DONE]);
const answer: Answer = (req) => (req.url === LENDINGS ? (req.params.get('pageSize') === '1' ? new Rows([], which(req).length) : which(req)) : undefined);
/** The reads of the list itself, not of the counts. */
const reads = (calls: readonly HttpRequest<unknown>[]): readonly HttpRequest<unknown>[] => calls.filter((c) => c.url === LENDINGS && c.params.get('pageSize') !== '1');

/** «الإعارات»; only the wire is faked. */
describe('LendingLendingsTab', () => {
  it('opens on the loans still with the families, with the drafts and all of them one press away', async () => {
    const { el, rows, press, words } = await openScreen(LendingLendingsTab, { answer });
    expect([...el.querySelectorAll('[data-testid^="ready-"]')].map(words)).toEqual(['لدى الأسر 2', 'مسودات 1', 'الكل 4']);
    expect(rows()).toHaveLength(2);
    await press('مسودات');
    expect(rows()).toEqual([expect.stringContaining('أسرة 3')]);
    await press('الكل');
    expect(rows()).toHaveLength(4);
  });

  it('«عرض الكل» of the late loans in «نظرة عامة» opens it on the late ones (?due=overdue), and the filter can be taken away', async () => {
    const { calls, press, dialog } = await openScreen(LendingLendingsTab, { answer, query: '?tab=lendings&due=overdue' });
    expect(['due', 'open'].map((k) => reads(calls).at(-1)!.params.get(k))).toEqual(['overdue', 'true']);
    await press('تصفية');
    await press('مسح التصفية', dialog());
    expect(reads(calls).at(-1)!.params.get('due')).toBeNull();
  });

  it('a row says the family and its member, the devices, when they were handed over, the date and the state', async () => {
    const { rows, press } = await openScreen(LendingLendingsTab, { answer });
    await press('الكل');
    for (const text of ['أسرة 1', 'منى أحمد', 'LND_000001', 'كرسي متحرك', plainText(formatDateOnly(day(-60))), 'متأخرة 5 أيام', 'لدى الأسرة']) expect(rows()[0]).toContain(text);
    expect(rows()[2]).toMatch(/أسرة 3.*كرسي متحرك.*—.*—.*مسودة/);
    expect(rows()[3]).toMatch(/أسرة 4.*أُعيدت كلها.*مُعاد/);
  });

  it('the search and «تصفية» narrow the list and its counts', async () => {
    const { el, calls, press, settle, dialog } = await openScreen(LendingLendingsTab, { answer });
    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'LND_000001';
    search.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 350));
    await settle();
    expect(reads(calls).at(-1)!.params.get('search')).toBe('LND_000001');
    expect(calls.filter((c) => c.params.get('pageSize') === '1').at(-1)!.params.get('search')).toBe('LND_000001');
    await press('تصفية');
    const pick = async (label: string, value: string): Promise<void> => {
      const field = [...dialog()!.querySelectorAll('label')].find((l) => l.textContent!.trim() === label)!;
      const select = document.getElementById(field.getAttribute('for')!) as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await settle();
    };
    await pick('الموعد', 'overdue');
    await pick('المدة', 'Fixed');
    expect(['due', 'periodType', 'open'].map((k) => reads(calls).at(-1)!.params.get(k))).toEqual(['overdue', 'Fixed', 'true']);
    // A state belongs to one ready list, so choosing one looks through all of them.
    await pick('الحالة', 'Cancelled');
    expect(['status', 'open'].map((k) => reads(calls).at(-1)!.params.get(k))).toEqual(['Cancelled', null]);
    expect(el.querySelector('[data-testid="filters-open"]')!.textContent).toContain('3');
    await press('مسح التصفية', dialog());
    expect(['status', 'due', 'periodType'].map((k) => reads(calls).at(-1)!.params.get(k))).toEqual([null, null, null]);
  });

  it('a link to the loans of one family shows all of them, and says so until it is dropped', async () => {
    const { el, calls, press } = await openScreen(LendingLendingsTab, { query: '?tab=lendings&familyId=f1', answer });
    expect(['familyId', 'open'].map((k) => reads(calls).at(-1)!.params.get(k))).toEqual(['f1', null]);
    expect(el.textContent).toContain('إعارات أسرة 1 فقط');
    await press('عرض كل الأسر');
    expect(reads(calls).at(-1)!.params.get('familyId')).toBeNull();
    expect(el.textContent).not.toContain('إعارات أسرة 1 فقط');
  });

  it('«قرض قائم» is a choice inside «إعارة جديدة», which opens only for who may change loans', async () => {
    const { el, dialog } = await openScreen(LendingLendingsTab, { query: '?tab=lendings&new=1', answer });
    expect(el.querySelector('ams-list-frame')!.textContent).not.toContain('قرض قائم');
    expect(dialog()!.textContent).toContain('قرض قائم');
    TestBed.resetTestingModule();
    const reader = await openScreen(LendingLendingsTab, { held: [View], query: '?tab=lendings&new=1', answer });
    expect(reader.dialog()).toBeNull();
  });

  it('a link opens a loan on the tab it names, and closing the window leaves the list', async () => {
    const { dialog, press } = await openScreen(LendingLendingsTab, {
      query: `?tab=lendings&open=${OUT[0].id}&at=log`,
      answer: (req) => (req.url.endsWith('/timeline') ? [] : req.url === `${LENDINGS}/${OUT[0].id}` ? detail(OUT[0]) : answer(req)),
    });
    expect(dialog()!.querySelector('[data-testid="lnd-timeline"]')).not.toBeNull();
    await press('إغلاق', dialog());
    expect(dialog()).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/inventory/lending?tab=lendings');
  });
});
