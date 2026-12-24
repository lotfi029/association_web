import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { FamilyLendingsTab } from './lendings-tab';

const BASE = '/api/families/fam/lendings';
const item = (n: number) => ({ lendingItemId: `i${n}`, lendingId: `l${n}`, lendingNumber: `LND-${n}`, unitNumber: `U-${n}`, productNameAr: 'كرسي متحرك', lentOn: '2026-12-01', daysWithFamily: 3, state: 'closed' });

describe('FamilyLendingsTab: loading, failure and retry', () => {
  let fixture: ComponentFixture<FamilyLendingsTab>;
  let http: HttpTestingController;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

  /** The waiting request of one list: «لديه الآن» and «السجل» share an address and differ by `state`. */
  const waiting = (path: string, state?: string): TestRequest => {
    const found = http.match((r) => r.url === BASE + path && (!state || String(r.params.get('state')) === state));
    expect(found.length).toBe(1);
    return found[0];
  };
  const settle = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
  };
  const refuse = (r: TestRequest, detail: string): void => r.flush({ type: 'x', title: 'Lending.Refused', status: 403, detail }, { status: 403, statusText: 'Forbidden' });
  /** What stands under a list's title, up to the next title. */
  const part = (title: string): { has: (what: string) => boolean; find: (what: string) => HTMLElement | null } => {
    const nodes: Element[] = [];
    let n = [...el().querySelectorAll('h3')].find((h) => h.textContent === title)!.nextElementSibling;
    for (; n && n.tagName !== 'H3'; n = n.nextElementSibling) nodes.push(n);
    const find = (what: string): HTMLElement | null => nodes.map((x) => (x.matches(what) ? x : x.querySelector(what)) as HTMLElement | null).find((x) => x) ?? null;
    return { find, has: (what) => find(what) !== null };
  };

  beforeEach(async () => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: PermissionService, useValue: { has: () => false } }],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(FamilyLendingsTab);
    fixture.componentRef.setInput('familyId', 'fam');
    fixture.detectChanges();
    await settle();
  });

  for (const [title, path, state] of [['لديه الآن', '', 'open'], ['السجل', '', 'all'], ['الأحداث', '/events', undefined], ['الإقرارات', '/attachments', undefined]] as const) {
    it(`«${title}»: loading, the server's sentence, then loading again on a retry`, async () => {
      expect(part(title).has('ams-loading')).toBe(true);
      refuse(waiting(path, state), 'لا تملك صلاحية العرض.');
      await settle();
      expect(part(title).has('ams-loading')).toBe(false);
      expect(part(title).find('ams-load-error strong')?.textContent).toBe('لا تملك صلاحية العرض.');
      expect(part(title).has('ams-load-error p')).toBe(false);

      part(title).find('[data-testid="load-retry"] button')!.click();
      await settle();
      expect([part(title).has('ams-loading'), part(title).has('ams-load-error')]).toEqual([true, false]);
      waiting(path, state).flush([]);
      await settle();
      expect([part(title).has('ams-loading'), part(title).has('ams-load-error')]).toEqual([false, false]);
    });
  }

  it('«السجل»: a page change keeps the table and its pager while the next page loads', async () => {
    const page = Array.from({ length: 20 }, (_, i) => item(i));
    waiting('', 'all').flush(page, { headers: { 'X-Total-Count': '45' } });
    await settle();
    const next = part('السجل').find('ams-pager button[aria-label="الصفحة التالية"]');
    expect(next).not.toBeNull();
    next!.click();
    await settle();
    expect([part('السجل').has('ams-loading'), part('السجل').has('ams-pager')]).toEqual([false, true]);
    const second = waiting('', 'all');
    expect(String(second.request.params.get('page'))).toBe('1');
    second.flush([item(99)], { headers: { 'X-Total-Count': '45' } });
    await settle();
    expect(part('السجل').find('ams-paged-table')?.textContent).toContain('LND-99');
  });
});
