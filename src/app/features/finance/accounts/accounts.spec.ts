import { HttpBackend, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { type Type, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { NEVER, of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { RECORD_WINDOW, type RecordRef } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import { FinanceNamesStore } from '@data/reference/finance-names.store';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { addDays, todayCairo } from '@util/date';
import { AccountDrawer } from './account-drawer';
import { AccountsListPage } from './accounts-list';
import { ReconciliationDrawer } from '../reconciliations/reconciliation-drawer';

const TODAY = todayCairo();
const account = (id: string, type: string, balance: number, lastReconciledOn: string | null) => ({
  id, number: `FAC_${id}`, nameAr: `حساب ${id}`, type, bankName: null, accountNumber: null, balance, isActive: true, lastReconciledOn, pendingIn: 0, pendingOut: 0,
  createdAtUtc: '2026-12-01T08:00:00Z', openingBalance: 0, openingDate: '2026-12-01', hasMovements: true, fundId: null, fundNameAr: null, funds: [{ fundId: 'F', nameAr: 'الصندوق العام', amount: 260 }, { fundId: null, nameAr: 'صناديق أخرى', amount: 40 }],
});
const ACCOUNTS = [account('bank', 'Bank', 5000.25, addDays(TODAY, -8)), account('bank2', 'Bank', 100, null), account('box', 'Cash', 300, addDays(TODAY, -7)), account('box2', 'Cash', 20.5, addDays(TODAY, -6))];
const move = (ledgerEntryId: string, patch: object) => ({
  ledgerEntryId, date: '2026-12-20', entryType: 'Income', amount: 10, running: 300, transactionId: `doc-${ledgerEntryId}`, number: `INC_${ledgerEntryId}`, transactionType: 'Income', categoryNameAr: 'تبرعات',
  counterpartyAr: 'متبرع', reference: null, ...patch,
});

describe('«الخزائن والبنوك»', () => {
  let accounts: ReturnType<typeof account>[];
  let calls: HttpRequest<unknown>[];
  let opened: RecordRef[];
  let held: (permission: string) => boolean;

  beforeEach(() => {
    accounts = ACCOUNTS;
    calls = [];
    opened = [];
    held = () => true;
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const handle = (req: HttpRequest<unknown>) => {
      calls.push(req);
      if (req.url === '/api/finance/accounts') return of(new HttpResponse({ body: accounts }));
      if (req.url === '/api/finance/accounts/box') return of(new HttpResponse({ body: accounts[2] }));
      if (req.url === '/api/finance/reports/account-statement') {
        const rows = [move('0', { entryType: 'Opening', amount: 100, transactionId: null, number: null, categoryNameAr: null, counterpartyAr: null, enteredByNameAr: 'سعاد علي', enteredAtUtc: '2026-12-01T08:00:00Z', fundNameAr: 'الصندوق العام' }), move('1', {}), move('2', { otherFund: true, transactionId: null, number: null, categoryNameAr: null, counterpartyAr: 'حركة من صندوق آخر' })];
        return of(new HttpResponse({ body: { opening: 0, closing: 300, rows, totalCount: 45, page: 1, pageSize: 20 } }));
      }
      return NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: RECORD_WINDOW, useValue: { open: (ref: RecordRef) => opened.push(ref) } },
        { provide: PermissionService, useValue: { has: (p: string) => held(p), hasAny: () => true, employeeId: () => 'me' } },
        { provide: FinanceNamesStore, useValue: { invalidate: () => undefined } },
        { provide: FundScopeStore, useValue: { ensureLoaded: () => undefined, ready: () => true, loaded: () => true, funds: signal([]), fundIdParam: () => null, selectedFundId: () => null } },
      ],
    });
  });

  const show = async <T>(type: Type<T>, inputs: Record<string, unknown> = {}) => {
    const fixture = TestBed.createComponent(type);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      for (let i = 0; i < 6; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r, 3));
      }
      fixture.detectChanges();
    };
    await settle();
    return { fixture, el, settle, text: (selector: string) => el.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null };
  };

  it('two groups, each with its total', async () => {
    const { el, text } = await show(AccountsListPage);
    expect([...el.querySelectorAll('[data-group]')].map((g) => g.getAttribute('data-group'))).toEqual(['Bank', 'Cash']);
    expect(text('[data-group="Bank"] [data-testid="group-total"]')).toBe('5,100.25 ج.م.');
    expect(text('[data-group="Cash"] [data-testid="group-total"]')).toBe('320.50 ج.م.');
  });

  it('marks a box not counted for 7 days, and a bank only when it was never checked or past its month', async () => {
    const { el } = await show(AccountsListPage);
    const due = (group: string) => [...el.querySelectorAll(`[data-group="${group}"] [data-testid="account-due"]`)].length;
    expect(due('Cash')).toBe(1);
    expect(due('Bank')).toBe(1);
    expect(el.textContent).toContain('لم يُطابق من قبل');
  });

  it('a row\'s button names the account in the address, and its window opens over the list', async () => {
    const { el, settle } = await show(AccountsListPage);
    expect(el.querySelector('[data-testid="reconciliation-create"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-group="Cash"] [data-next="reconcile"] button')!.click();
    await settle();
    expect(TestBed.inject(Router).url).toContain('check=box');
    expect(el.querySelector('[data-testid="reconciliation-create"]')).not.toBeNull();
  });

  const countedToday = () => ACCOUNTS.map((a) => (a.id === 'box' ? { ...a, lastReconciledOn: TODAY } : a));

  it('a box counted today has no button, its window says so, and the address of its count opens nothing', async () => {
    accounts = countedToday();
    await TestBed.inject(Router).navigateByUrl('/?check=box');
    const list = await show(AccountsListPage);
    expect(list.el.querySelectorAll('[data-group="Cash"] [data-next="reconcile"]')).toHaveLength(1);
    expect(list.el.querySelector('[data-testid="drawer-window"]')).toBeNull();
    const { el, text } = await show(AccountDrawer, { accountId: 'box' });
    expect(el.querySelector('[data-testid="account-reconcile"]')).toBeNull();
    expect(text('[data-testid="account-checked-today"]')).toBe('جُردت اليوم');
  });

  it('the count that was just finished stays on screen when the list behind is read again', async () => {
    const { fixture, el, settle } = await show(AccountsListPage);
    el.querySelector<HTMLButtonElement>('[data-group="Cash"] [data-next="reconcile"] button')!.click();
    await settle();
    accounts = countedToday();
    fixture.debugElement.query(By.directive(ReconciliationDrawer)).componentInstance.changed.emit();
    await settle();
    expect(el.querySelectorAll('[data-group="Cash"] [data-next="reconcile"]')).toHaveLength(1);
    expect(el.querySelector('[data-testid="drawer-window"]')).not.toBeNull();
  });

  it('the window opens on the balance and every movement; a row opens its document, another fund\'s opens nothing', async () => {
    const { el, text } = await show(AccountDrawer, { accountId: 'box' });
    expect(text('[data-testid="account-balance"]')).toContain('300.00');
    expect(text('[data-testid="account-funds"]')).toBe('لمن هذا المال؟الصندوق العام260.00 ج.م.صناديق أخرى40.00 ج.م.');
    const asked = calls.find((c) => c.url.endsWith('/account-statement'))!;
    expect(asked.params.get('sort')).toBe('-date');
    expect(asked.params.get('from')! < '2026-01-01' && asked.params.get('to') === TODAY).toBe(true);
    const rows = [...el.querySelectorAll('[data-testid="account-movements"] tbody tr')];
    expect(rows).toHaveLength(3);
    rows[1].querySelector<HTMLButtonElement>('button')!.click();
    expect(opened).toEqual([{ kind: 'transaction', id: 'doc-1' }]);
    expect(rows[2].textContent).toContain('حركة من صندوق آخر');
    expect(rows[2].querySelector('button, a')).toBeNull();
    expect(el.querySelector('ams-pager nav')).not.toBeNull();
  });

  it('a starting balance has no document: its row opens a window that says what, where and who', async () => {
    const { el, settle, text } = await show(AccountDrawer, { accountId: 'box' });
    expect(text('[data-testid="opening-balance-detail"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-entry="0"] button')!.click();
    await settle();
    expect(opened).toEqual([]);
    const said = document.querySelector('[data-testid="opening-balance-detail"]')!.textContent!;
    for (const part of ['100.00', 'الصندوق العام', '20/12/2026', 'سعاد علي']) expect(said).toContain(part);
  });

  it('the main box: marked from its window, said in the list and in the window, never offered for a bank account', async () => {
    const posts = () => calls.filter((c) => c.method === 'POST').map((c) => [c.url, c.body]);
    const settings = async (accountId: string) => {
      const shown = await show(AccountDrawer, { accountId });
      [...shown.el.querySelectorAll<HTMLButtonElement>('[role="tab"]')].at(-1)!.click();
      await shown.settle();
      return shown;
    };
    const box = await settings('box');
    expect(box.text('[data-testid="account-set-main"]')).toBe('اجعلها الخزينة الرئيسية');
    box.el.querySelector<HTMLButtonElement>('[data-testid="account-set-main"] button')!.click();
    expect(posts()).toEqual([['/api/finance/accounts/box/main', { isMain: true }]]);

    accounts = ACCOUNTS.map((a) => (a.id === 'box' ? { ...a, isMain: true } : a));
    const main = await settings('box');
    expect(main.text('[data-testid="account-set-main"]')).toBe('إلغاء كونها الرئيسية');
    expect(main.el.textContent).toContain('الخزينة الرئيسية');
    expect((await show(AccountsListPage)).el.querySelectorAll('[data-testid="account-main"]')).toHaveLength(1);

    accounts = [ACCOUNTS[0], ACCOUNTS[1], ACCOUNTS[0]];
    expect((await settings('box')).el.querySelector('[data-testid="account-set-main"]')).toBeNull();
  });

  it('without the reports permission it opens on the details and asks for no statement', async () => {
    held = (p) => p !== 'Finance.Reports.View';
    const { el } = await show(AccountDrawer, { accountId: 'box' });
    expect(el.querySelector('[data-testid="account-detail"]')).not.toBeNull();
    expect(calls.some((c) => c.url.includes('/reports/'))).toBe(false);
  });

  it('without the manage and prepare permissions there is no edit, no stop and no check', async () => {
    held = (p) => !['Finance.Accounts.Manage', 'Finance.Reconciliation.Prepare'].includes(p);
    const { el, settle } = await show(AccountDrawer, { accountId: 'box' });
    [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')].at(-1)!.click();
    await settle();
    expect(el.querySelector('[data-testid="account-detail"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="account-reconcile"]')).toBeNull();
    expect(el.textContent).not.toContain('تعطيل الحساب');
  });
});
