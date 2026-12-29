import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { PermissionService } from '@core/permissions/permission.service';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { SpnNowTab } from './spn-now-tab';

const payment = (i: number) => ({ id: `p${i}`, number: `P-${i}`, sponsorshipId: 's1', sponsorshipNameAr: 'كفالة يتيم', supplierNameAr: 'مؤسسة الخير', amount: 500, paidOn: '2026-06-01', status: 'Pending' });
const order = (i: number) => ({ id: `o${i}`, number: `SO-${i}`, sponsorshipId: 's1', sponsorshipNameAr: 'كفالة يتيم', total: 900, status: 'Prepared', createdAtUtc: `2026-06-0${i}T08:00:00Z` });

describe('«المطلوب الآن» of the sponsorships', () => {
  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });

  async function setup(): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: CLOSE_PROGRAM, useValue: { open: () => undefined } },
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true } },
        {
          provide: SpnApiService,
          useValue: {
            due: () => of({ rows: [], total: 0, cashTotal: 0, heldTotal: 0, dueTotal: 0 }),
            payments: () => of({ items: [payment(1), payment(2)], totalCount: 40 }),
            orders: ({ status }: { status: string }) => of(status === 'Prepared' ? { items: [order(1), order(2)], totalCount: 30 } : { items: [], totalCount: 0 }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(SpnNowTab);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('the line that says how many rows show leads to all of them', async () => {
    const el = await setup();
    const lines = [...el.querySelectorAll('p.under')].map((p) => [p.querySelector('a')?.textContent, p.querySelector('a')?.getAttribute('href')]);
    expect(lines).toEqual([['عرض الكل', '/sponsorships?tab=payments'], ['عرض الكل', '/sponsorships?tab=orders']]);
  });

  it('each row is named for a screen reader: by its sponsor, and by the number of its order', async () => {
    const el = await setup();
    const names = (card: string) => [...el.querySelectorAll(`[data-testid="${card}"] tbody th[scope="row"]`)].map((th) => th.textContent!.trim());
    expect(names('spn-now-payments')).toEqual(['مؤسسة الخير', 'مؤسسة الخير']);
    expect(names('spn-now-orders')).toEqual(['SO-2', 'SO-1']);
  });
});
