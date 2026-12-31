import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import type { TransactionSummary } from '@data/finance/models/transaction.model';
import { plainText } from '@util/date';
import { TransactionsPage } from './transactions-page';

const LIST = '/api/finance/transactions';
const FAMILIES = '/api/finance/lookups/beneficiaries';
const VIEWS_KEY = 'ams.views.E1.ftx.register';
/** The rows that fit: the fewest there are, as a test's window has no height. */
const FIT = '5';

const row = (id: string, more: Partial<Record<keyof TransactionSummary, unknown>> = {}) =>
  ({
    id, number: `TX-${id}`, type: 'Income', status: 'Approved', date: '2026-12-01', amount: 5, fundId: 'F1', fundNameAr: 'صندوق', toFundId: null, isInterFund: false,
    accountId: 'A1', accountNameAr: 'الخزينة', isSystemGenerated: false, needsReview: false, notes: `بيان ${id}`, ...more,
  }) as unknown as TransactionSummary;
const fund = (id: string, nameAr: string) => ({ id, code: id, nameAr, kind: 'General', isActive: true });

/** The page through the real router and HTTP client; only the wire is faked. */
describe('TransactionsPage', () => {
  let calls: HttpRequest<unknown>[];
  let rows: readonly TransactionSummary[];
  let funds: readonly ReturnType<typeof fund>[];
  let denied: readonly string[];
  /** Every permission of the caller; null: all but `denied`. */
  let reads: readonly string[] | null;
  let fails: boolean;
  /** The document `9`, when it is asked for. */
  let asked9: object | null;
  const family = { id: 'B1', number: 'F1', fullNameAr: 'أسرة أولى' };

  beforeEach(() => {
    calls = [];
    rows = [row('1', { source: 'Kitchen' }), row('2', { source: 'Manual' })];
    funds = [fund('F1', 'صندوق')];
    denied = [];
    reads = null;
    fails = false;
    asked9 = null;
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const handle = (req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> => {
      calls.push(req);
      if (req.url === '/api/finance/funds') return of(new HttpResponse({ body: funds }));
      if (req.url === '/api/finance/accounts') return of(new HttpResponse({ body: [{ id: 'A1', number: '1', nameAr: 'الخزينة', fundId: 'F1', fundNameAr: 'صندوق' }] }));
      if (req.url === LIST && fails) return throwError(() => new HttpErrorResponse({ status: 500, url: LIST }));
      if (req.url === LIST) return of(new HttpResponse({ body: { items: rows, totalCount: 60, page: 1, pageSize: 20 } }));
      if (req.url === `${LIST}/9` && asked9) return of(new HttpResponse({ body: asked9 }));
      if (req.url === FAMILIES) return of(new HttpResponse({ body: req.params.has('ids') ? [family] : [family, { id: 'B2', number: 'F2', fullNameAr: 'أسرة أخرى' }] }));
      return NEVER;
    };
    const has = (p: string) => (reads ? reads.includes(p) : !denied.includes(p));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'finance/transactions', component: TransactionsPage }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has, hasAny: () => true, employeeId: () => 'E1' } },
      ],
    });
  });
  afterEach(() => localStorage.clear());

  const open = async (query = '') => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/finance/transactions?tab=register${query}`, TransactionsPage);
    const el = harness.routeNativeElement!;
    const settle = async (ms = 5) => {
      for (let i = 0; i < 3; i++) {
        await new Promise((r) => setTimeout(r, ms));
        harness.detectChanges();
      }
    };
    await settle();
    /** Its pieces of text, with a space between two. */
    const text = (e: Element) => {
      const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      let all = '';
      while (walker.nextNode()) all += ` ${walker.currentNode.textContent}`;
      return plainText(all).replace(/\s+/g, ' ').trim();
    };
    const press = async (label: string) => {
      [...el.querySelectorAll('button')].find((b) => text(b).startsWith(label))!.click();
      await settle();
    };
    const source = () => el.querySelector<HTMLSelectElement>('[data-testid="source-filter"] select')!;
    const choose = async (value: string) => {
      source().value = value;
      source().dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
    };
    /** What each row says under a title. */
    const column = (title: string) => {
      const at = [...el.querySelectorAll('thead th')].findIndex((t) => text(t) === title);
      return [...el.querySelectorAll('tbody tr')].map((r) => text(r.children[at]));
    };
    const chips = () => [...el.querySelectorAll('.ams-chip')].map(text);
    const viewOn = () => [...el.querySelectorAll('.ams-views__view--on')].map((v) => v.getAttribute('data-view'));
    return { el, settle, text, press, source, choose, column, chips, viewOn };
  };
  /** The list's own last call (a view's count asks for one row). */
  const asked = () => calls.filter((c) => c.url === LIST && c.params.get('size') !== '1').at(-1)!.params;
  const askedAll = () => Object.fromEntries(asked().keys().map((k) => [k, asked().get(k)]));
  const address = () => TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams;

  describe('«المصدر»', () => {
    it('is part of the row; an API that does not send it, or sends an unknown one, shows «—»', async () => {
      rows = [row('1', { source: 'Kitchen' }), row('2'), row('3', { source: 'Payroll' })];
      expect((await open()).column('المصدر')).toEqual(['المطبخ', '—', '—']);
    });

    it('filters the list and is kept in the address', async () => {
      const { press, source, choose } = await open();
      expect(asked().has('source')).toBe(false);
      await press('تصفية');
      expect([...source().options].map((o) => o.textContent!.trim())).toEqual(['كل المصادر', 'المخزن', 'المطبخ', 'احتياجات الأسر', 'الكفالات', 'القرض الحسن', 'إدخال يدوي']);
      await choose('Kitchen');
      expect(asked().get('source')).toBe('Kitchen');
      expect(address()).toEqual({ tab: 'register', source: 'Kitchen' });
      await choose('');
      expect(asked().has('source')).toBe(false);
      expect(address()).toEqual({ tab: 'register' });
    });

    it('chosen on a later page goes back to page 1 and stays in the address', async () => {
      const { press, choose } = await open('&page=2');
      await press('تصفية');
      await choose('Loans');
      expect(address()).toEqual({ tab: 'register', source: 'Loans' });
      expect([asked().get('source'), asked().get('page')]).toEqual(['Loans', '1']);
    });

    it('an address with a source opens on it, on its page, and says so above the rows', async () => {
      const { press, source, chips } = await open('&source=Needs&page=2');
      expect([asked().get('source'), asked().get('page')]).toEqual(['Needs', '2']);
      expect(chips()).toEqual(['المصدر: احتياجات الأسر']);
      await press('تصفية');
      expect(source().value).toBe('Needs');
    });

    it('an unknown source in the address is never sent', async () => {
      await open('&source=Payroll');
      expect(asked().has('source')).toBe(false);
    });

    it('«مسح التصفية» clears it with the party, from the address too, on a later page as well', async () => {
      const { press } = await open('&source=Kitchen&partyType=Family&partyId=B1&page=2');
      expect([asked().get('source'), asked().get('partyType')]).toEqual(['Kitchen', 'Family']);
      await press('تصفية');
      await press('مسح التصفية');
      expect([asked().has('source'), asked().has('partyType')]).toEqual([false, false]);
      expect(address()).toEqual({ tab: 'register' });
    });

    it('takes part in the saved views: no fixed view is the current one while it is set, and picking one clears it', async () => {
      const { press, viewOn } = await open('&source=Kitchen');
      expect(viewOn()).toEqual([]);
      await press('الكل');
      expect(viewOn()).toEqual(['all']);
      expect(asked().has('source')).toBe(false);
      expect(address()).toEqual({ tab: 'register' });
    });
  });

  describe('the ready lists', () => {
    it('are the six in their order, then the flagged documents, each with its count and its own list', async () => {
      const { el, text, press, viewOn, chips } = await open();
      expect([...el.querySelectorAll('button[data-view]')].map(text)).toEqual(['الكل 60', 'تنتظر الترحيل 60', 'قبض 60', 'صرف 60', 'تحويل 60', 'تحويل بين الصناديق 60', 'تحتاج مراجعة 60']);
      const queries: readonly (readonly [string, string, object])[] = [
        ['تنتظر الترحيل', 'waiting', { status: 'Draft' }],
        ['تحويل 60', 'move', { type: 'Transfer' }],
        ['تحويل بين الصناديق 60', 'funds', { type: 'FundTransfer' }],
        ['تحتاج مراجعة', 'review', { needsAction: 'true', needsReview: 'true' }],
      ];
      for (const [label, id, params] of queries) {
        await press(label);
        expect(viewOn()).toEqual([id]);
        expect(askedAll()).toEqual({ ...params, page: '1', size: FIT });
        expect(address()).toEqual({ tab: 'register', ...params });
        expect(chips()).toEqual([]);
      }
    });

    it('open the old address of «تحتاج إجراء», which the finance home still links to', async () => {
      const { chips } = await open('&needsAction=true');
      expect(askedAll()).toEqual({ needsAction: 'true', page: '1', size: FIT });
      expect(chips()).toEqual(['المطلوب: تحتاج إجراء']);
    });

    it('open a view saved on the page before, with every filter it had', async () => {
      const every = {
        accountId: 'A1', categoryId: 'C1', from: '2026-12-01', fundId: 'F1', needsAction: 'true', needsReview: 'true', partyId: 'S1', partyType: 'Sponsor',
        search: 'تبرع', source: 'Needs', status: 'Approved', to: '2026-12-25', type: 'Expense',
      };
      localStorage.setItem(VIEWS_KEY, JSON.stringify([{ id: 'u1', label: 'عرضي', query: new URLSearchParams(every).toString() }]));
      const { el, press, viewOn } = await open();
      await press('عرضي');
      expect(viewOn()).toEqual(['u1']);
      expect(askedAll()).toEqual({ ...every, page: '1', size: FIT });
      expect(address()).toEqual({ tab: 'register', ...every });
      expect(el.querySelector<HTMLInputElement>('[data-testid="register-search"]')!.value).toBe('تبرع');
      expect(JSON.parse(localStorage.getItem(VIEWS_KEY)!)).toHaveLength(1);
    });
  });

  describe('the filters', () => {
    it('a family: searched in the Finance lookup, then named in its chip', async () => {
      const { el, press, settle, chips } = await open();
      await press('تصفية');
      const kind = el.querySelector<HTMLSelectElement>('[data-testid="party-filter-type"] select')!;
      expect([...kind.options].map((o) => o.textContent!.trim())).toEqual(['الكل', 'كفيل', 'أسرة', 'مورد']);
      kind.value = 'Family';
      kind.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
      expect(address()).toEqual({ tab: 'register' });
      el.querySelector<HTMLInputElement>('[data-testid="party-filter-party"] input')!.dispatchEvent(new Event('focus'));
      await settle();
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent!.includes('أسرة أولى'))!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      await settle();
      expect(address()).toEqual({ tab: 'register', partyType: 'Family', partyId: 'B1' });
      expect([asked().get('partyType'), asked().get('partyId')]).toEqual(['Family', 'B1']);
      expect(chips()).toEqual(['الطرف: أسرة أولى']);
    });

    it('a sponsor from an address, for who may not look sponsors up: named as the rows name them, and not offered', async () => {
      reads = ['Finance.Transactions.View'];
      rows = [row('1', { party: { type: 'Sponsor', id: 'S1', nameAr: 'كفيل أول' } })];
      const { chips } = await open('&partyType=Sponsor&partyId=S1');
      expect(asked().get('partyType')).toBe('Sponsor');
      expect(chips()).toEqual(['الطرف: كفيل أول']);
    });

    it('come back from the address by name, and a chip takes off its own', async () => {
      const { el, settle, chips } = await open('&type=Income&accountId=A1&from=2026-12-01&fundId=F1');
      expect(askedAll()).toEqual({ type: 'Income', accountId: 'A1', from: '2026-12-01', fundId: 'F1', page: '1', size: FIT });
      expect(chips()).toEqual(['الصندوق: صندوق', 'الحساب: الخزينة', 'النوع: قبض', 'من تاريخ: 01/12/2026']);
      el.querySelector<HTMLButtonElement>('.ams-chip button[aria-label="إزالة الخزينة"]')!.click();
      await settle();
      expect(address()).toEqual({ tab: 'register', type: 'Income', from: '2026-12-01', fundId: 'F1' });
    });

    it('the search waits for the typing to stop, then is sent and kept', async () => {
      const { el, settle } = await open();
      const box = el.querySelector<HTMLInputElement>('[data-testid="register-search"]')!;
      box.value = ' 1,500 ';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await settle(130);
      expect(asked().get('search')).toBe('1,500');
      expect(address()).toEqual({ tab: 'register', search: '1,500' });
    });

    it('the fund filter has the user’s funds only', async () => {
      funds = [fund('F1', 'العام'), fund('F2', 'المطبخ')];
      const { el, press } = await open();
      await press('تصفية');
      expect([...el.querySelectorAll('[data-testid="fund-filter"] option')].map((o) => o.textContent!.trim())).toEqual(['كل الصناديق', 'العام', 'المطبخ']);
    });

    it('a user without all the funds stays on the header’s fund, whatever the address names', async () => {
      denied = ['Finance.Funds.AllFunds'];
      funds = [fund('F2', 'المطبخ')];
      const { el, press } = await open('&fundId=F1');
      expect(calls.filter((c) => c.url === LIST).every((c) => c.params.get('fundId') === 'F2')).toBe(true);
      expect(address()).toEqual({ tab: 'register' });
      await press('تصفية');
      expect(el.querySelector('[data-testid="fund-filter"]')).toBeNull();
      expect(el.querySelector('[data-testid="fund-from-header"]')!.textContent).toContain('المطبخ');
    });
  });

  describe('the row', () => {
    it('says the other party and the number, the type, the fund over the account, the signed amount and the status', async () => {
      rows = [row('1', { type: 'Expense', status: 'Draft', amount: 1500, counterpartyNameAr: 'مورد الخضار' })];
      const { column } = await open();
      expect(column('المستند')).toEqual(['مورد الخضار TX-1 · 01/12/2026 بيان 1']);
      expect(column('النوع')).toEqual(['صرف']);
      expect(column('الصندوق والحساب')).toEqual(['صندوق الخزينة']);
      expect(column('المبلغ (ج.م)')).toEqual(['−1,500.00']);
      expect(column('الحالة')).toEqual(['مسودة']);
    });

    it('a name or an amount that is not given is «—»; a draft with none yet says so', async () => {
      rows = [row('1', { amount: null, accountNameAr: null, notes: null }), row('2', { amount: 0, accountId: null, accountNameAr: null, notes: null })];
      const { column } = await open();
      expect(column('المستند')[0]).toBe('— TX-1 · 01/12/2026');
      expect(column('الصندوق والحساب')).toEqual(['صندوق —', 'صندوق لم يُحدد']);
      expect(column('المبلغ (ج.م)')).toEqual(['—', 'لم يُحدَّد']);
    });

    it('a transfer between funds shows both sides, with an older API too, and never guesses a hidden fund', async () => {
      funds = [fund('F1', 'العام'), fund('F2', 'المطبخ')];
      const move = { type: 'Transfer', isInterFund: true, fundNameAr: 'العام', toFundId: 'F2', fromAccountNameAr: 'أ', toAccountNameAr: 'ب' };
      rows = [row('1', { ...move, toFundNameAr: 'المطبخ' }), row('2', move), row('3', { ...move, toFundNameAr: null })];
      expect((await open()).column('الصندوق والحساب')).toEqual(['العام ← المطبخ أ ← ب', 'العام ← المطبخ أ ← ب', 'العام ← — أ ← ب']);
    });
  });

  it('chosen rows go to «تغيير الصندوق» together, and another filter starts the choice again', async () => {
    const { el, settle } = await open();
    expect(el.querySelector('[data-testid="tx-bulk-fund"]')).toBeNull();
    const ticks = () => [...el.querySelectorAll<HTMLElement>('tbody [role="checkbox"]')];
    ticks().forEach((t) => t.click());
    await settle();
    el.querySelector<HTMLButtonElement>('[data-testid="tx-bulk-fund"] button')!.click();
    await settle();
    expect(plainText(el.querySelector('[data-testid="change-fund-what"]')!.textContent!)).toContain('وعددها 2');
    const list = [...el.querySelectorAll<HTMLButtonElement>('.ams-views button')].find((b) => b.textContent!.includes('قبض'))!;
    list.click();
    await settle();
    expect(ticks().map((t) => t.getAttribute('aria-checked'))).toEqual(['false', 'false']);
  });

  it('chosen rows go to one file, also for who may not move them; the sheet asks for its permission', async () => {
    denied = ['Finance.Transactions.Create', 'Finance.Funds.Manage', 'Finance.Reports.Export'];
    const { el, settle } = await open();
    [...el.querySelectorAll<HTMLElement>('tbody [role="checkbox"]')].forEach((t) => t.click());
    await settle();
    expect(el.querySelector('[data-testid="tx-bulk-fund"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-testid="tx-export"] button, button[data-testid="tx-export"]')!.click();
    await settle();
    expect([...el.querySelectorAll('[data-action-id]')].map((b) => b.getAttribute('data-action-id'))).toEqual(['pdf']);
  });

  it('`?open=&do=next` opens the document at what it lacks once: with it on screen the address asks for the document alone', async () => {
    asked9 = {
      ...row('9', { type: 'Expense', status: 'Draft', amount: 0, source: 'Manual' }), categoryId: null, createdBy: 'E1', createdAtUtc: '2026-12-20T08:00:00Z', hasAttachment: false,
      reversesTransactionId: null, reversedByTransactionId: null, reverseBlocked: null,
    };
    const { el, settle } = await open('&open=9&do=next');
    await settle();
    expect(el.querySelector('app-transaction-drawer [role="dialog"]')).not.toBeNull();
    expect(el.querySelector(`label[for="${document.activeElement?.id}"]`)?.textContent?.trim()).toBe('البند');
    expect(address()).toEqual({ tab: 'register', open: '9' });
  });

  it('has the three buttons for a user who may create', async () => {
    const buttons = (el: Element) => [...el.querySelectorAll('[data-testid="register-actions"] button')].map((b) => b.textContent!.trim());
    expect(buttons((await open()).el)).toEqual(['قبض', 'صرف', 'تحويل']);
  });

  it('without the permission to create there is no button', async () => {
    denied = ['Finance.Transactions.Create'];
    expect((await open()).el.querySelector('[data-testid="register-actions"]')).toBeNull();
  });

  it('a failed read says so and offers another try', async () => {
    fails = true;
    const { el } = await open();
    expect(el.querySelector('[data-testid="register-error"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="transactions-table"]')).toBeNull();
  });
});
