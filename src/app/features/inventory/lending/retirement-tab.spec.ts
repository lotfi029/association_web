import type { HttpRequest } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { request, requestDetail, REQUESTS, Retire } from './device.fixture';
import { openScreen, Rows, View, type Answer } from './lending.fixture';
import { LendingRetirementTab } from './retirement-tab';

const WAITS = request(1, { items: [{ nameAr: 'سرير طبي', quantity: 1 }, { nameAr: 'كرسي متحرك', quantity: 2 }] });
const DONE = request(2, { status: 'Approved', statusAr: 'تم التكهين', reason: 'Obsolete', reasonAr: 'متقادم', details: null, canDecide: false });
const HELD = [View, Retire];

const which = (req: HttpRequest<unknown>): readonly unknown[] => [WAITS, DONE].filter((r) => !req.params.get('status') || r.status === req.params.get('status'));
const answer: Answer = (req) => (req.url === REQUESTS ? (req.params.get('pageSize') === '1' ? new Rows([], which(req).length) : which(req)) : undefined);

/** «التكهين»; only the wire is faked. */
describe('LendingRetirementTab', () => {
  it('opens on the requests that wait, each with what it takes out, why, and its one button', async () => {
    const { el, rows, press, words } = await openScreen(LendingRetirementTab, { held: HELD, answer });
    expect([...el.querySelectorAll('[data-testid^="ready-"]')].map(words)).toEqual(['تنتظر التكهين 1', 'الكل 2']);
    expect(rows()).toEqual([expect.stringMatching(/سرير طبي، كرسي متحرك ×2.*RTR_000001.*تالف.*انكسر الإطار.*المخزن الرئيسي.*بانتظار التكهين.*تكهين/)]);
    expect([...el.querySelectorAll('tbody button')].map(words)).toEqual(['تكهين']);
    await press('الكل');
    expect(rows()).toHaveLength(2);
    expect(rows()[1]).toMatch(/متقادم.*تم التكهين/);
    expect(el.querySelectorAll('tbody button')).toHaveLength(1);
  });

  it('a request is carried out from its row, and the list is read again', async () => {
    let done = false;
    const { el, press, sent, dialog, words } = await openScreen(LendingRetirementTab, {
      held: HELD,
      answer: (req) => {
        if (req.method === 'PUT') return ((done = true), null);
        return done && req.params.get('status') === 'Pending' ? new Rows([], 0) : answer(req);
      },
    });
    await press('تكهين', el.querySelector('tbody'));
    expect(words(dialog())).toContain('سرير طبي، كرسي متحرك ×2');
    await press('تكهين', dialog());
    expect(sent('PUT').map((c) => c.url)).toEqual([`${REQUESTS}/${WAITS.id}/approve`]);
    expect(el.textContent).toContain('لا طلبات تنتظر التكهين.');
  });

  it('a row opens the request in its window, which has its own page', async () => {
    const { el, dialog, settle, words } = await openScreen(LendingRetirementTab, { held: HELD, answer: (req) => (req.url === `${REQUESTS}/${WAITS.id}` ? requestDetail(WAITS) : answer(req)) });
    el.querySelector<HTMLElement>('tbody tr')!.click();
    await settle();
    expect(words(dialog()!.querySelector('h2'))).toBe('سرير طبي، كرسي متحرك ×2');
    expect([...dialog()!.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? words(b))).toContain('فتح كصفحة');
  });

  it('the search and «تصفية» narrow the list and its counts', async () => {
    const { el, calls, press, settle, dialog } = await openScreen(LendingRetirementTab, { held: HELD, answer });
    const reads = () => calls.filter((c) => c.url === REQUESTS && c.params.get('pageSize') !== '1');
    const asked = (...keys: string[]) => keys.map((k) => reads().at(-1)!.params.get(k));
    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'AST_000005';
    search.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 350));
    await settle();
    expect(asked('search', 'status')).toEqual(['AST_000005', 'Pending']);
    await press('تصفية');
    const pick = async (label: string, value: string): Promise<void> => {
      const field = [...dialog()!.querySelectorAll('label')].find((l) => l.textContent!.trim() === label)!;
      const select = document.getElementById(field.getAttribute('for')!) as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await settle();
    };
    await pick('السبب', 'Damaged');
    expect(asked('reason', 'status')).toEqual(['Damaged', 'Pending']);
    expect(calls.filter((c) => c.params.get('pageSize') === '1').at(-1)!.params.get('reason')).toBe('Damaged');
    await pick('الحالة', 'Cancelled');
    expect(asked('status')).toEqual(['Cancelled']);
  });
});
