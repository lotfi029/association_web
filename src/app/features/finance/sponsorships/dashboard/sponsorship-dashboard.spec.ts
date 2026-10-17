import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { SponsorshipDashboardPage } from './sponsorship-dashboard';

const URL_ = '/api/finance/sponsorships/dashboard';
const FUNDS = ['f1', 'f2', 'f3'].map((id) => ({ id, code: id.toUpperCase(), nameAr: `صندوق ${id}`, kind: 'General', isActive: true }));

/** Change detection and effects, then the timers they queued (not `whenStable()`: the dashboard request stays open). */
const settle = async (fixture: ComponentFixture<unknown>) => {
  for (let i = 0; i < 3; i++) {
    TestBed.tick();
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
  }
};

/**
 * BS-W7 (C-4): the dashboard's fund filter follows the header fund until the user picks a fund in the filter; after
 * that it keeps their choice. N1: setting the select's `[value]` from code (the follow itself) must not count as a pick,
 * so the follow survives several header switches.
 */
describe('SponsorshipDashboardPage fund filter (BS-W7 C-4)', () => {
  const header = signal<string | null>('f1');
  let http: HttpTestingController;
  let fixture: ComponentFixture<SponsorshipDashboardPage>;

  beforeEach(async () => {
    header.set('f1');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: PermissionService, useValue: { has: () => false } },
        {
          provide: FundScopeStore,
          useValue: { ensureLoaded: () => undefined, ready: signal(true), fundIdParam: header, funds: signal(FUNDS) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SponsorshipDashboardPage);
    document.body.append(fixture.nativeElement);
    await settle(fixture);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  /** The fund of each dashboard request sent since the last call ('' = no `fundId`, every fund in scope). */
  const sentFunds = () => http.match((r) => r.url === URL_).map((r) => r.request.params.get('fundId') ?? '');
  const select = () => fixture.nativeElement.querySelector('[data-testid="dashboard-fund"] select') as HTMLSelectElement;

  it('follows every header switch while the user has not picked (f1 → f2 → f3)', async () => {
    expect(sentFunds()).toEqual(['f1']);
    header.set('f2');
    await settle(fixture);
    expect(sentFunds()).toEqual(['f2']);
    expect(select().value).toBe('f2');
    header.set('f3');
    await settle(fixture);
    expect(sentFunds()).toEqual(['f3']);
    expect(select().value).toBe('f3');
  });

  it('after the user picks a fund in the filter, a header switch no longer moves it', async () => {
    expect(sentFunds()).toEqual(['f1']);
    header.set('f2');
    await settle(fixture);
    expect(sentFunds()).toEqual(['f2']);

    // The user's own pick: «كل الصناديق», then «تطبيق».
    select().value = '';
    select().dispatchEvent(new Event('change'));
    await settle(fixture);
    const apply = [...fixture.nativeElement.querySelectorAll('button')].find((b) => (b as HTMLButtonElement).textContent?.includes('تطبيق')) as HTMLButtonElement;
    apply.click();
    await settle(fixture);
    expect(sentFunds()).toEqual(['']);

    header.set('f3');
    await settle(fixture);
    expect(sentFunds()).toEqual([]);
    expect(select().value).toBe('');
  });
});
