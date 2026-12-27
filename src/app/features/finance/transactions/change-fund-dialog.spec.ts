import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { ChangeFundDialog, type ChangeFundAsk } from './change-fund-dialog';

const FUNDS = [
  { id: 'a', code: 'A', nameAr: 'صندوق أ', kind: 'Other', isActive: true },
  { id: 'b', code: 'B', nameAr: 'صندوق ب', kind: 'Other', isActive: true },
  { id: 'c', code: 'C', nameAr: 'صندوق موقوف', kind: 'Other', isActive: false },
];

@Component({ imports: [ChangeFundDialog], template: `<app-change-fund-dialog [ask]="ask()" (closed)="closes = closes + 1; ask.set(null)" (changed)="changes = changes + 1" />` })
class Host {
  readonly ask = signal<ChangeFundAsk | null>(null);
  closes = 0;
  changes = 0;
}

describe('ChangeFundDialog', () => {
  let posts: unknown[];
  let answer: () => Observable<HttpResponse<unknown>>;

  beforeEach(() => {
    posts = [];
    answer = () => of(new HttpResponse({ body: { moved: 2, skipped: [] } }));
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const handle = (req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> => {
      if (req.url === '/api/finance/funds') return of(new HttpResponse({ body: FUNDS }));
      if (req.url !== '/api/finance/transactions/change-fund') return NEVER;
      posts.push(req.body);
      return answer();
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, employeeId: () => 'E1' } },
      ],
    });
  });

  const open = async (ask: ChangeFundAsk) => {
    const fixture = TestBed.createComponent(Host);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r));
        fixture.detectChanges();
      }
    };
    fixture.componentInstance.ask.set(ask);
    await settle();
    const by = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const press = async (name: string) => {
      [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!.click();
      await settle();
    };
    const pick = async (value: string) => {
      const select = el.querySelector('select')!;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await settle();
    };
    return { host: fixture.componentInstance, el, by, press, pick };
  };
  const some: ChangeFundAsk = { what: { transactionIds: ['1', '2'] }, count: 2, leaving: 'a' };

  it('offers the running funds but the one they leave, and asks for one before anything is sent', async () => {
    const { el, by, press } = await open(some);
    expect([...el.querySelectorAll('option')].map((o) => o.textContent?.trim())).toEqual(['اختر الصندوق', 'صندوق ب']);
    await press('نقل');
    expect(by('change-fund-error')!.textContent).toContain('اختر الصندوق الجديد');
    expect(posts).toEqual([]);
  });

  it('moves them all and closes', async () => {
    const { host, press, pick } = await open(some);
    await pick('b');
    await press('نقل');
    expect(posts).toEqual([{ fundId: 'b', transactionIds: ['1', '2'] }]);
    expect([host.changes, host.closes]).toEqual([1, 1]);
  });

  it('stays open to list what did not move, each with its reason', async () => {
    answer = () => of(new HttpResponse({ body: { moved: 1, skipped: [{ id: '2', number: 'EXP_2', code: 'Finance.FundFixedLoan', detail: 'مستند القرض يبقى في صندوقه.' }] } }));
    const { host, by, press, pick } = await open({ what: { fromFundId: 'a' }, count: 2, leaving: 'a' });
    await pick('b');
    await press('نقل');
    expect(posts).toEqual([{ fundId: 'b', fromFundId: 'a' }]);
    expect(by('change-fund-result')!.textContent).toContain('نُقل 1 من 2');
    expect(by('change-fund-skipped')!.textContent!.replace(/\s+/g, ' ')).toContain('EXP_2: مستند القرض يبقى في صندوقه.');
    expect([host.changes, host.closes]).toEqual([1, 0]);
    await press('تم');
    expect(host.closes).toBe(1);
  });

  it('a refusal shows the server\'s words and moves nothing', async () => {
    answer = () => throwError(() => new HttpErrorResponse({ status: 409, error: { title: 'Finance.FundInactive', status: 409, detail: 'الصندوق غير نشط.' } }));
    const { host, by, press, pick } = await open(some);
    await pick('b');
    await press('نقل');
    expect(by('change-fund-error')!.textContent).toContain('الصندوق غير نشط');
    expect([host.changes, host.closes]).toEqual([0, 0]);
  });
});
