import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, delay, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { addDays, dateInputText, todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { TypedWork } from '@ui/overlay/typed-work';
import { type CheckAccount, type CheckStart, ReconciliationDrawer } from './reconciliation-drawer';

const API = '/api/finance/reconciliations';
const TODAY = todayCairo();
const ACCOUNTS: readonly CheckAccount[] = [
  { id: 'box', number: 'FAC_1', nameAr: 'الخزينة', type: 'Cash', isActive: true, balance: 1000, lastReconciledOn: null },
  { id: 'bank', number: 'FAC_2', nameAr: 'بنك مصر', type: 'Bank', isActive: true, balance: 1000, lastReconciledOn: null },
];

@Component({
  imports: [ReconciliationDrawer],
  template: `<app-reconciliation-drawer [reconciliationId]="id()" [start]="start()" [accounts]="accounts()" (closed)="close()" />`,
})
class Host {
  readonly id = signal<string | null>(null);
  readonly start = signal<CheckStart | null>(null);
  readonly accounts = signal(ACCOUNTS);
  closes = 0;
  close(): void {
    this.closes++;
    this.id.set(null);
    this.start.set(null);
  }
}

interface Move {
  readonly ledgerEntryId: string;
  readonly amount: number;
  readonly otherFund?: boolean;
}
interface Check {
  id: string;
  kind: string;
  accountId: string;
  asOfDate: string;
  status: string;
  preparedBy: string;
  counted: number | null;
  lines: { denomination: number; count: number }[];
  statement: number | null;
  cleared: string[];
  difference: number | null;
  reason: string | null;
  fundId?: string | null;
}

/** The API's rules, as `Finance.Application/Features/Reconciliations` has them; only the wire is faked. */
class FakeApi {
  book = 1000;
  moves: Move[] = [
    { ledgerEntryId: 'm1', amount: 700 },
    { ledgerEntryId: 'm2', amount: -200 },
  ];
  checks: Check[] = [];
  funds: unknown[] = [];
  calls: string[] = [];
  exported: unknown = null;
  /** The next call that ends with this fails once. */
  failOnce: string | null = null;

  open(patch: Partial<Check>): Check {
    const check: Check = {
      id: `r${this.checks.length + 1}`, kind: 'CashCount', accountId: 'box', asOfDate: TODAY, status: 'Draft', preparedBy: 'me',
      counted: null, lines: [], statement: null, cleared: [], difference: null, reason: null, ...patch,
    };
    this.checks.push(check);
    return check;
  }
  private preview(c: Check): number | null {
    if (c.kind === 'CashCount') return c.counted === null ? null : c.counted - this.book;
    const waiting = this.moves.filter((m) => !c.cleared.includes(m.ledgerEntryId)).reduce((sum, m) => sum + m.amount, 0);
    return c.statement === null ? null : c.statement - (this.book - waiting);
  }
  private detail(c: Check) {
    return {
      ...c, number: `REC_${c.id}`, accountNumber: 'FAC', accountNameAr: ACCOUNTS.find((a) => a.id === c.accountId)!.nameAr, accountType: '', fundId: 'F',
      systemBalance: c.status === 'Approved' ? this.book : null, countedBalance: c.counted, statementBalance: c.statement, outstandingIn: 0, outstandingOut: 0,
      notes: null, adjustmentTransactionId: null, adjustmentNumber: c.difference ? 'ADJ_1' : null, submittedAtUtc: null, approvedAtUtc: null, cancelledAtUtc: null, cancelReason: null,
      cashCount: c.lines.map((l) => ({ ...l, total: l.denomination * l.count })), clearedLedgerEntryIds: c.cleared,
      previewSystemBalance: this.book, previewOutstandingIn: 0, previewOutstandingOut: 0, previewDifference: this.preview(c),
    };
  }
  private refuse(status: number, title: string): Observable<never> {
    return throwError(() => new HttpErrorResponse({ status, error: { title, status, detail: `رسالة الخادم ${title}` } }));
  }

  handle(req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> {
    const ok = (body: unknown) => of(new HttpResponse({ body })).pipe(delay(1));
    if (req.method !== 'GET') this.calls.push(`${req.method} ${req.url.slice(API.length)}`);
    if (this.failOnce && req.method !== 'GET' && req.url.endsWith(this.failOnce)) {
      this.failOnce = null;
      return this.refuse(500, 'Server.Error');
    }
    if (req.url === `${API}/export`) {
      this.exported = req.body;
      return NEVER;
    }
    if (req.url === '/api/finance/funds') return ok(this.funds);
    if (!req.url.startsWith(API)) return ok([]);
    const [, id, step] = req.url.slice(API.length).split('/');
    const isOpen = (c: Check) => c.status === 'Draft' || c.status === 'PendingApproval';
    if (!id && req.method === 'GET') {
      const items = this.checks.filter((c) => c.accountId === req.params.get('accountId') && c.status === req.params.get('status'));
      return ok({ items: items.map((c) => ({ ...c, createdAtUtc: '2026-12-20T08:00:00Z' })), totalCount: items.length, page: 1, pageSize: 1 });
    }
    if (!id) {
      const { accountId, kind, asOfDate } = req.body as Check;
      if (this.checks.some((c) => c.accountId === accountId && isOpen(c))) return this.refuse(409, 'Reconciliation.OpenExists');
      return ok({ id: this.open({ accountId, kind, asOfDate }).id });
    }
    const check = this.checks.find((c) => c.id === id)!;
    if (!step) return ok(this.detail(check));
    if (step === 'candidates') return ok(this.moves.map((m) => ({ date: TODAY, entryType: 'Income', transactionId: 't', transactionNumber: `INC_${m.ledgerEntryId}`, ...m, cleared: check.cleared.includes(m.ledgerEntryId) })));
    if (check.status !== 'Draft') return this.refuse(409, 'Reconciliation.InvalidTransition');
    if (step === 'cash-count') {
      check.lines = (req.body as { lines: Check['lines'] }).lines;
      check.counted = check.lines.reduce((sum, l) => sum + l.denomination * l.count, 0);
    } else if (step === 'statement-balance') check.statement = (req.body as { statementBalance: number }).statementBalance;
    else if (step === 'cleared-items') check.cleared = (req.body as { ledgerEntryIds: string[] }).ledgerEntryIds;
    else if (step === 'cancel') check.status = 'Cancelled';
    else if (step === 'submit') {
      const difference = this.preview(check)!;
      const { reason, fundId } = req.body as { reason: string | null; fundId?: string | null };
      if (difference !== 0 && !reason) return this.refuse(400, 'Reconciliation.ReasonRequired');
      Object.assign(check, { status: 'Approved', difference, reason, fundId });
      return ok({ id, difference, adjustmentTransactionId: null, adjustmentNumber: difference ? 'ADJ_1' : null });
    }
    return ok(null);
  }
}

describe('ReconciliationDrawer: a count and a bank check in one window', () => {
  let api: FakeApi;
  let held: (permission: string) => boolean;

  beforeEach(() => {
    api = new FakeApi();
    held = () => true;
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle: (req: HttpRequest<unknown>) => api.handle(req) } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: PermissionService, useValue: { has: (p: string) => held(p), hasAny: () => true, employeeId: () => 'me' } },
      ],
    });
  });

  const show = async (open: { start?: CheckStart; id?: string }, accounts = ACCOUNTS) => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.accounts.set(accounts);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
      for (let i = 0; i < 12; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r, 4));
      }
      fixture.detectChanges();
    };
    const host = fixture.componentInstance;
    const reopen = async (next: { start?: CheckStart; id?: string }) => {
      host.id.set(next.id ?? null);
      host.start.set(next.start ?? null);
      await settle();
    };
    await reopen(open);
    const by = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const text = (id: string) => by(id)?.textContent?.replace(/[\u200e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim() ?? null;
    const button = (id: string) => by(id)?.querySelector('button') ?? null;
    const press = async (id: string) => {
      button(id)!.click();
      await settle();
    };
    const type = async (id: string, value: string) => {
      const input = by(id)!.querySelector('input')!;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
    };
    const typeDate = async (iso: string) => {
      const input = el.querySelector<HTMLInputElement>('input[data-date]')!;
      input.value = dateInputText(iso);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
    };
    const box = (entry: string) => el.querySelector<HTMLInputElement>(`[data-entry="${entry}"] input`)!;
    const tick = async (entry: string) => {
      box(entry).click();
      await settle();
    };
    const close = async () => {
      by('drawer-close')!.click();
      await settle();
    };
    return { host, el, settle, reopen, by, text, button, press, type, typeDate, box, tick, close };
  };
  const count: CheckStart = { kind: 'CashCount', accountId: 'box' };
  const bank: CheckStart = { kind: 'BankStatement', accountId: 'bank' };
  const creates = () => api.calls.filter((c) => c === 'POST ').length;

  it('a count with no difference: one press, no reason asked, nothing made before it', async () => {
    const w = await show({ start: count });
    expect(w.text('check-book')).toContain('1,000.00');
    await w.type('check-typed', '1000');
    expect(w.text('check-difference')).toBe('مطابق: لا فرق.');
    expect(w.by('check-reason')).toBeNull();
    expect(api.calls).toEqual([]);
    await w.press('check-save');
    expect(api.calls).toEqual(['POST ', 'PUT /r1/cash-count', 'POST /r1/submit']);
    expect(api.checks[0]).toMatchObject({ status: 'Approved', counted: 1000, difference: 0, reason: null });
    expect(w.by('approved-detail')).not.toBeNull();
    expect(w.button('check-save')).toBeNull();
  });

  it('a count with a difference: over or short in words, and a reason before anything is made', async () => {
    const w = await show({ start: count });
    await w.type('check-typed', '1050');
    expect(w.text('check-difference')).toContain('زيادة 50.00 ج.م.');
    await w.type('check-typed', '950.5');
    expect(w.text('check-difference')).toContain('عجز 49.50 ج.م.');
    await w.press('check-save');
    expect(api.calls).toEqual([]);
    expect(w.text('check-reason')).toContain('اكتب سبب الفرق.');
    await w.type('check-reason', 'فكة');
    await w.press('check-save');
    expect(api.checks[0]).toMatchObject({ status: 'Approved', difference: -49.5, reason: 'فكة' });
  });

  it('a difference says which fund bears it: the general one is suggested, another may be picked', async () => {
    api.funds = [['K', 'صندوق المطبخ', 'Kitchen'], ['G', 'صندوق الخير العام', 'General']].map(([id, nameAr, kind]) => ({ id, code: id, nameAr, kind, isActive: true }));
    const w = await show({ start: count });
    await w.type('check-typed', '1000');
    expect(w.by('check-fund')).toBeNull();
    await w.type('check-typed', '950');
    const picker = w.by('check-fund')!.querySelector('select')!;
    expect(picker.value).toBe('G');
    picker.value = 'K';
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    await w.type('check-reason', 'فكة');
    await w.press('check-save');
    expect(api.checks[0]).toMatchObject({ status: 'Approved', difference: -50, fundId: 'K' });
  });

  it('a double press makes and saves one', async () => {
    const w = await show({ start: count });
    await w.type('check-typed', '1000');
    const save = w.button('check-save')!;
    save.click();
    save.click();
    await w.settle();
    expect(creates()).toBe(1);
    expect(api.calls.filter((c) => c.endsWith('/submit')).length).toBe(1);
  });

  it('a failed step keeps what was typed, and the next press goes on with the same check', async () => {
    api.failOnce = '/cash-count';
    const w = await show({ start: count });
    await w.type('check-typed', '990');
    await w.type('check-reason', 'سبب مكتوب');
    await w.press('check-save');
    expect(w.text('reconciliation-error')).toContain('رسالة الخادم');
    expect(w.by('check-typed')!.querySelector('input')!.value).toBe('990');
    expect(w.by('check-reason')!.querySelector('input')!.value).toBe('سبب مكتوب');
    await w.press('check-save');
    expect(creates()).toBe(1);
    expect(api.checks).toHaveLength(1);
    expect(api.checks[0]).toMatchObject({ status: 'Approved', difference: -10, reason: 'سبب مكتوب' });
  });

  it('a failed submit is tried again on the same check', async () => {
    api.failOnce = '/submit';
    const w = await show({ start: count });
    await w.type('check-typed', '1000');
    await w.press('check-save');
    expect(api.checks[0].status).toBe('Draft');
    await w.press('check-save');
    expect(creates()).toBe(1);
    expect(api.checks[0].status).toBe('Approved');
  });

  it('a movement posted meanwhile stops the press: nothing is saved for a figure nobody saw', async () => {
    const w = await show({ start: count });
    await w.type('check-typed', '1000');
    api.book = 900;
    await w.press('check-save');
    expect(api.checks[0].status).toBe('Draft');
    expect(w.text('reconciliation-error')).toContain('تغيّر الفرق');
    expect(w.text('check-difference')).toContain('زيادة 100.00 ج.م.');
  });

  it('an amount the denominations cannot make is refused before anything is made', async () => {
    const w = await show({ start: count });
    await w.type('check-typed', '1000.1');
    await w.type('check-reason', 'سبب');
    await w.press('check-save');
    expect(w.text('reconciliation-error')).toContain('أصغر فئة معتمدة');
    expect(api.calls).toEqual([]);
  });

  it('the denominations are one press away, and their count is saved as it is', async () => {
    const w = await show({ start: count });
    w.by('count-switch')!.click();
    await w.settle();
    const five = w.el.querySelector<HTMLInputElement>('[data-denomination="200"] input')!;
    five.value = '5';
    five.dispatchEvent(new Event('input', { bubbles: true }));
    await w.settle();
    expect(w.text('count-total')).toContain('1,000.00');
    await w.press('check-save');
    expect(api.checks[0].lines).toEqual([{ denomination: 200, count: 5 }]);
    expect(w.by('cash-count')).not.toBeNull();
  });

  it('a count left half way is continued, with what was counted', async () => {
    const w = await show({ start: count });
    await w.type('check-typed', '800');
    await w.press('check-later');
    expect(w.host.closes).toBe(1);
    expect(api.checks[0]).toMatchObject({ status: 'Draft', counted: 800 });
    await w.reopen({ start: count });
    expect(w.text('check-started')).toContain('جرد مفتوح منذ');
    expect(w.by('check-typed')!.querySelector('input')!.value).toBe('800');
    await w.type('check-reason', 'سبب');
    await w.press('check-save');
    expect(creates()).toBe(1);
    expect(api.checks[0]).toMatchObject({ status: 'Approved', difference: -200 });
  });

  it('closing an open check saves what was typed; closing a new one asks first', async () => {
    const w = await show({ start: count });
    await w.type('check-typed', '10');
    await w.close();
    expect(w.host.closes).toBe(0);
    expect(w.by('dialog-discard')).not.toBeNull();
    expect(TestBed.inject(TypedWork).any()).toBe(true);
    await w.press('dialog-cancel');
    expect(w.host.closes).toBe(1);
    expect(api.calls).toEqual([]);

    api.open({ counted: null });
    await w.reopen({ start: count });
    await w.type('check-typed', '640');
    await w.close();
    expect(w.host.closes).toBe(2);
    expect(api.checks[0]).toMatchObject({ status: 'Draft', counted: 640 });
  });

  const lastChecked = (lastReconciledOn: string) => ACCOUNTS.map((a) => ({ ...a, lastReconciledOn }));

  it('an account checked today says so, and asks for no figure', async () => {
    const w = await show({ start: count }, lastChecked(TODAY));
    expect(w.text('checked-today')).toBe('جُردت اليوم');
    expect(w.by('check-typed')).toBeNull();
    expect(w.by('check-save')).toBeNull();
    await w.reopen({ start: bank });
    expect(w.text('checked-today')).toBe('طوبقت حتى اليوم');
    expect(w.by('check-typed')).toBeNull();
    await w.close();
    expect(w.host.closes).toBe(1);
    expect(api.calls).toEqual([]);
  });

  it('a date up to the last check, or after today, is refused as it is typed', async () => {
    const w = await show({ start: bank }, lastChecked(addDays(TODAY, -3)));
    for (const [days, refused] of [[-3, true], [-2, false], [1, true], [0, false]] as const) {
      await w.typeDate(addDays(TODAY, days));
      expect(w.by('date-problem') !== null, `${days}`).toBe(refused);
    }
    await w.typeDate(addDays(TODAY, -3));
    await w.type('check-typed', '10');
    await w.press('check-save');
    expect(api.calls).toEqual([]);
  });

  it('a date the newly picked account does not take is said at once, and nothing is made', async () => {
    const w = await show({ start: count }, [...ACCOUNTS, { ...ACCOUNTS[0], id: 'box2', lastReconciledOn: addDays(TODAY, -1) }]);
    await w.typeDate(addDays(TODAY, -4));
    expect(w.by('date-problem')).toBeNull();
    const select = w.el.querySelector('select')!;
    select.value = 'box2';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await w.settle();
    expect(w.text('date-problem')).toContain('بعد آخر جرد');
    await w.type('check-typed', '10');
    await w.press('check-save');
    expect(api.calls).toEqual([]);
  });

  it('closing a new check asks first when only its date or its notes were written', async () => {
    const w = await show({ start: count });
    await w.typeDate(addDays(TODAY, -1));
    await w.close();
    expect(w.host.closes).toBe(0);
    expect(w.by('dialog-discard')).not.toBeNull();
    await w.close();
    expect(w.host.closes).toBe(1);

    await w.reopen({ start: count });
    w.by('check-notes-toggle')!.click();
    await w.settle();
    await w.type('check-notes', 'ملاحظة');
    await w.close();
    expect(w.host.closes).toBe(1);
    expect(w.by('dialog-discard')).not.toBeNull();
    await w.press('dialog-cancel');
    expect(w.host.closes).toBe(2);

    await w.reopen({ start: count });
    await w.close();
    expect(w.host.closes).toBe(3);
  });

  it('closing an open check with a reason typed says it is not kept, then saves the count and leaves', async () => {
    api.open({ counted: 900, lines: [{ denomination: 1, count: 900 }] });
    const w = await show({ start: count });
    await w.type('check-reason', 'فكة');
    await w.close();
    expect(w.host.closes).toBe(0);
    expect(w.text('dialog-discard')).toContain('ستكتبه من جديد');
    // Typing again is not a yes.
    await w.type('check-typed', '800');
    await w.close();
    expect(w.host.closes).toBe(0);
    expect(api.calls).toEqual([]);
    await w.press('dialog-cancel');
    expect(w.host.closes).toBe(1);
    expect(api.checks[0]).toMatchObject({ status: 'Draft', counted: 800, reason: null });
  });

  it('«حفظ وإكمال لاحقًا» with a reason typed says it must be written again before it saves', async () => {
    const w = await show({ start: count });
    await w.type('check-typed', '800');
    await w.type('check-reason', 'فكة');
    await w.press('check-later');
    expect(w.host.closes).toBe(0);
    expect(api.calls).toEqual([]);
    expect(w.text('dialog-discard')).toContain('ستكتبه من جديد');
    await w.press('check-later');
    expect(w.host.closes).toBe(1);
    expect(api.checks[0]).toMatchObject({ status: 'Draft', counted: 800, reason: null });
    expect(TestBed.inject(ToastBus).messages().at(-1)?.text).toContain('بقي الجرد مفتوحًا');
  });

  it('both tables of a count are cards on a phone: every cell of a row has its label', async () => {
    const labels = (w: Awaited<ReturnType<typeof show>>) => {
      expect(w.by('cash-count')!.classList.contains('ams-cards-phone')).toBe(true);
      return [...w.by('cash-count')!.querySelectorAll('tbody tr:first-child td')].map((c) => c.getAttribute('data-label'));
    };
    const typing = await show({ start: count });
    typing.by('count-switch')!.click();
    await typing.settle();
    expect(labels(typing)).toEqual(['الفئة', 'العدد', 'القيمة']);
    api.open({ status: 'Approved', counted: 400, lines: [{ denomination: 200, count: 2 }] });
    expect(labels(await show({ id: 'r1' }))).toEqual(['الفئة', 'العدد', 'القيمة']);
  });

  it('a bank check: every box ticked, the difference follows the ticks, the unticked one is not cleared', async () => {
    const w = await show({ start: bank });
    expect(w.text('lock-sentence')).toContain('لكل الوحدات');
    await w.type('check-typed', '300');
    await w.press('check-save');
    expect(api.calls).toEqual(['POST ', 'PUT /r1/cleared-items', 'PUT /r1/statement-balance']);
    expect(w.box('m1').checked && w.box('m2').checked).toBe(true);
    expect(w.text('check-difference')).toContain('عجز 700.00 ج.م.');
    await w.tick('m1');
    expect(w.text('check-book')).toContain('300.00');
    expect(w.text('check-difference')).toBe('مطابق: لا فرق.');
    await w.press('check-save');
    expect(api.checks[0]).toMatchObject({ status: 'Approved', cleared: ['m2'], difference: 0 });
  });

  it('ticks are right for the movements that are not on screen', async () => {
    api.moves = Array.from({ length: 130 }, (_, i) => ({ ledgerEntryId: `m${i}`, amount: 1 }));
    const w = await show({ start: bank });
    await w.type('check-typed', '999');
    await w.press('check-save');
    expect(w.el.querySelectorAll('[data-entry]')).toHaveLength(50);
    await w.tick('m3');
    expect(w.text('ticks-count')).toBe('129 من 130');
    await w.press('check-save');
    expect(api.checks[0].cleared).toHaveLength(129);
    expect(api.checks[0]).toMatchObject({ status: 'Approved', difference: 0 });
  });

  it('a bank check left half way opens with its own ticks', async () => {
    api.open({ kind: 'BankStatement', accountId: 'bank', statement: 300, cleared: ['m2'], preparedBy: 'other' });
    const w = await show({ start: bank });
    expect(w.box('m1').checked).toBe(false);
    expect(w.box('m2').checked).toBe(true);
    expect(w.text('check-difference')).toBe('مطابق: لا فرق.');
    await w.press('check-save');
    expect(creates()).toBe(0);
    expect(api.checks[0].status).toBe('Approved');
  });

  it("a movement of another fund is not named in the bank check", async () => {
    api.moves = [{ ledgerEntryId: 'm1', amount: 10, otherFund: true }];
    api.open({ kind: 'BankStatement', accountId: 'bank', statement: 1000, cleared: ['m1'] });
    const w = await show({ id: 'r1' });
    const row = w.el.querySelector('[data-entry="m1"]')!;
    expect(row.textContent).toContain('حركة من صندوق آخر');
    expect(row.textContent).not.toContain('INC_');
    expect(row.querySelector('a, button')).toBeNull();
  });

  it('a check opened by someone else in between is shown, and nothing typed is written to it', async () => {
    const w = await show({ start: count });
    await w.type('check-typed', '1000');
    api.open({ preparedBy: 'other', counted: 400, lines: [{ denomination: 200, count: 2 }] });
    await w.press('check-save');
    expect(api.checks).toHaveLength(1);
    expect(api.checks[0]).toMatchObject({ status: 'Draft', counted: 400 });
    expect(w.text('check-started')).toContain('جرد مفتوح');
  });

  it('goes to a file in any state, once there is something saved', async () => {
    const w = await show({ start: count });
    expect(w.by('check-export')).toBeNull();
    api.open({ counted: 400, status: 'Cancelled' });
    await w.reopen({ id: 'r1' });
    w.el.querySelector<HTMLButtonElement>('[data-action-id="pdf"]')!.click();
    await w.settle();
    expect(api.exported).toEqual({ ids: ['r1'], format: 'pdf' });
  });

  it('without the permission an open check is read only', async () => {
    held = (p) => p !== 'Finance.Reconciliation.Prepare';
    api.open({ counted: 400, lines: [{ denomination: 200, count: 2 }] });
    const w = await show({ id: 'r1' });
    expect(w.by('reconciliation-detail')).not.toBeNull();
    expect(w.by('check-save')).toBeNull();
    expect(w.by('check-cancel')).toBeNull();
    expect(w.by('check-typed')).toBeNull();
    expect(w.by('cash-count')).not.toBeNull();
  });
});
