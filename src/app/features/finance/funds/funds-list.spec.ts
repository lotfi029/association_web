import { HttpBackend, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { FundsListPage } from './funds-list';

const FUNDS = '/api/finance/funds';
const { Funds, Transactions } = FinancePermissions;
const fund = (id: string, nameAr: string, balance: number) => ({
  id, code: id, nameAr, kind: 'Other', isSystem: false, isActive: true, notes: null, balance, cashBalance: balance, bankBalance: 0, accountCount: 1, waitingIn: 0, waitingOut: 0, waitingCount: 0,
  allowNegative: false, servesModule: null,
});

/** «الصناديق» over the real router and HTTP client; only the wire is faked. */
describe('FundsListPage: `?feed=<fund>`, the transfer into a fund', () => {
  let held: readonly string[];

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    held = [Funds.View, Transactions.View, Transactions.Create];
    const handle = (req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> => {
      if (req.url.startsWith(FUNDS)) return of(new HttpResponse({ body: [fund('F1', 'صندوق الخير', 100), fund('F2', 'صندوق المطبخ', -50), fund('F3', 'صندوق التعليم', -10)] }));
      return NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'finance/funds', component: FundsListPage }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: CLOSE_PROGRAM, useValue: { open: () => undefined } },
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)), employeeId: () => 'e1' } },
      ],
    });
  });

  const open = async (query: string) => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/finance/funds${query}`, FundsListPage);
    const el = harness.routeNativeElement!;
    const settle = async () => {
      for (let i = 0; i < 5; i++) {
        await new Promise((r) => setTimeout(r, 5));
        harness.detectChanges();
      }
    };
    await settle();
    const form = () => el.querySelector('app-transaction-create-drawer [role="dialog"]');
    return {
      settle, form,
      /** The fund the open transfer goes into. */
      into: () => {
        const label = [...(form()?.querySelectorAll('label') ?? [])].find((l) => l.textContent?.trim() === 'إلى صندوق');
        const select = label && el.querySelector<HTMLSelectElement>(`#${label.htmlFor}`);
        return select?.selectedOptions[0]?.textContent?.trim();
      },
      url: () => TestBed.inject(Router).url,
    };
  };

  it('opens once: with the form on screen the address no longer asks for it, so a reload after the transfer opens no second one', async () => {
    const { form, into, settle, url } = await open('?feed=F2');
    expect(form()).not.toBeNull();
    expect(into()).toContain('صندوق المطبخ');
    expect(url()).toBe('/finance/funds');
    // Another fund is asked for, as from another notification.
    await TestBed.inject(Router).navigateByUrl('/finance/funds?feed=F3');
    await settle();
    expect(into()).toContain('صندوق التعليم');
    expect(url()).toBe('/finance/funds');
  });

  it('opens nothing for who may not make a transfer', async () => {
    held = [Funds.View];
    const { form, url } = await open('?feed=F2');
    expect(form()).toBeNull();
    expect(url()).toBe('/finance/funds');
  });
});
