import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { SpnNeedsTab } from './needs/spn-needs-tab';
import { SpnOrdersTab } from './orders/spn-orders-tab';
import { SpnPaymentsTab } from './payments/spn-payments-tab';
import { SpnSponsorshipsTab } from './sponsorships/spn-sponsorships-tab';

const VIEW = 'Beneficiaries.Sponsorships.View';
const family = { kind: 'Family', familyId: 'f1', familyNumber: 'BEN_1', familyNameAr: 'أسرة' };
const row = (id: string) => ({
  id, number: `N-${id}`, nameAr: 'كفالة', titleAr: 'احتياج', type: 'Direct', kind: 'Cash', nature: 'Cash', status: 'Draft', recipient: family, dueDate: '2026-12-01', startDate: '2026-12-01',
  currentAmount: 5, sponsorshipNumber: 'S-1', sponsorshipNameAr: 'كفالة', total: 5, lineCount: 1, confirmedCount: 0, createdAtUtc: '2026-12-24T08:00:00Z', activeFamilies: 0, activeNeeds: 0,
  supplierNameAr: 'كفيل', amount: 5, paidOn: '2026-12-01',
});

/** association_docs#332: each list of «الكفالات» ticks its rows and asks for one file of them. */
describe('«تصدير» in the lists of the sponsorships', () => {
  afterEach(() => TestBed.resetTestingModule());

  it.each<[string, Type<unknown>]>([
    ['sponsorships', SpnSponsorshipsTab], ['orders', SpnOrdersTab], ['payments', SpnPaymentsTab], ['needs', SpnNeedsTab],
  ])('%s', async (list, tab) => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => p === VIEW } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: CLOSE_PROGRAM, useValue: { open: () => undefined } },
      ],
    });
    const fixture = TestBed.createComponent(tab);
    const http = TestBed.inject(HttpTestingController);
    const settle = async (): Promise<void> => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    await settle();
    http.expectOne((r) => r.url === `/api/spn/${list}`).flush([row('1'), row('2')], { headers: { 'X-Total-Count': '2' } });
    await settle();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector(`[data-testid="spn-${list}-export"]`)).toBeNull();
    el.querySelectorAll<HTMLElement>('[data-row-id] [role="checkbox"]').forEach((t) => t.click());
    await settle();
    el.querySelector<HTMLButtonElement>(`button[data-testid="spn-${list}-export"]`)!.click();
    await settle();
    // The sheet asks for the permission this reader has not.
    const formats = [...el.querySelectorAll<HTMLButtonElement>('[data-action-id]')];
    expect(formats.map((b) => b.getAttribute('data-action-id'))).toEqual(['pdf']);
    formats[0].click();
    const asked = http.expectOne(`/api/spn/${list}/export`);
    expect([asked.request.method, asked.request.body]).toEqual(['POST', { ids: ['1', '2'], format: 'pdf' }]);
  });
});
