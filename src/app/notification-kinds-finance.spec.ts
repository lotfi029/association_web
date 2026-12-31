import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationsWindow } from '@core/notifications/notifications-window';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
// The windows' own chunks, loaded with this file: a test then times no download, only the window.
import '@features/notifications/notification-list';
import '@features/notifications/notification-records';
import { notificationsWindow } from './notifications-window';

const N = '/api/notifications';
const { Accounts, Funds, Loans, Reconciliation, Transactions } = FinancePermissions;
const words = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** The kinds of «الحسابات» from the bell to the address of their action; only the wire is faked. */
describe('the finance notifications', () => {
  let http: HttpTestingController;
  let windows: NotificationsWindow;

  const start = (held: readonly string[]): void => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { employeeId: () => 'e1', has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    windows = TestBed.runInInjectionContext(notificationsWindow);
  };
  beforeEach(() => TestBed.resetTestingModule());
  afterEach(() => TestBed.resetTestingModule());

  /** Opens the list, answers with one notification of this kind, and presses it. */
  const pick = async (kind: number, titleAr: string, records: readonly { recordId: string; nameAr: string }[]): Promise<void> => {
    const answer = (): void => {
      TestBed.inject(ApplicationRef).tick();
      const row = { id: 'n1', kind, module: 'finance', titleAr, lineAr: records.map((r) => r.nameAr).join('، '), sentAtUtc: '2026-12-30T07:15:00Z', isUnread: false, isDone: false, isLate: false, total: records.length, remaining: records.length };
      http.match((r) => r.method === 'GET' && r.url === N).forEach((r) => r.flush({ items: [row], modules: ['finance'] }, { headers: { 'X-Total-Count': '1' } }));
      http.match((r) => r.method === 'GET' && r.url === `${N}/n1`).forEach((r) => r.flush({ id: 'n1', kind, module: 'finance', titleAr, total: records.length, records }));
      http.match((r) => r.url === `${N}/unread-count`).forEach((r) => r.flush({ unread: 0 }));
    };
    windows.open();
    const row = await vi.waitFor(() => {
      answer();
      const found = document.querySelector<HTMLElement>('[data-testid="notification-open"]');
      if (!found) throw new Error('the list has not opened');
      return found;
    }, { timeout: 10_000, interval: 5 });
    row.click();
    await vi.waitFor(() => {
      answer();
      if (!document.querySelector('app-notification-records [data-record]') && url() === '/') throw new Error('nothing opened');
    }, { timeout: 10_000, interval: 5 });
  };
  const url = (): string => TestBed.inject(Router).url;
  const records = (): string[] => [...document.querySelectorAll('app-notification-records [data-record]')].map(words);

  const CASES = [
    { kind: 29, titleAr: 'تأخر سداد قسط', needs: [Loans.View, Loans.Collect], page: 'القرض الحسن', button: 'تحصيل قسط', opens: '/finance/loans?collect=r1' },
    { kind: 30, titleAr: 'موعد متابعة مستفيد اليوم', needs: [Loans.View], page: 'القرض الحسن', button: 'فتح القرض', opens: '/finance/loans?open=r1' },
    { kind: 31, titleAr: 'حركة تلقائية بانتظار الترحيل أو المراجعة', needs: [Transactions.View, Transactions.Submit], page: 'الحركات', button: 'ترحيل أو مراجعة', opens: '/finance/transactions?open=r1&do=next' },
    { kind: 32, titleAr: 'حساب بلا مراجعة منذ 30 يومًا', needs: [Accounts.View, Funds.AllFunds, Reconciliation.View, Reconciliation.Prepare], page: 'الخزائن والبنوك', button: 'جرد أو مطابقة', opens: '/finance/accounts?check=r1' },
    { kind: 33, titleAr: 'صندوق برصيد سالب', needs: [Funds.View, Transactions.View, Transactions.Create], page: 'الصناديق', button: 'تحويل بين الصناديق', opens: '/finance/funds?feed=r1' },
  ];

  for (const c of CASES) {
    it(`${c.titleAr}: one goes straight to «${c.button}»`, async () => {
      start(c.needs);
      await pick(c.kind, c.titleAr, [{ recordId: 'r1', nameAr: 'الأول' }]);
      await vi.waitFor(() => expect(url()).toBe(c.opens));
    });

    it(`${c.titleAr}: several are listed, each with its button; without one of its permissions there is none`, async () => {
      start(c.needs);
      const two = [{ recordId: 'r1', nameAr: 'الأول' }, { recordId: 'r2', nameAr: 'الثاني' }];
      await pick(c.kind, c.titleAr, two);
      expect(words(document.querySelector('app-notification-records h2'))).toBe(c.page);
      expect(records()).toEqual([`الأول${c.button}`, `الثاني${c.button}`]);
      for (const missing of c.needs) {
        TestBed.resetTestingModule();
        start(c.needs.filter((p) => p !== missing));
        await pick(c.kind, c.titleAr, two);
        expect(records(), missing).toEqual(['الأول', 'الثاني']);
      }
    });
  }
});
