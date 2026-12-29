import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, RouterLink } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { BeneficiaryProfilePage } from './beneficiary-profile-page';

const FAMILY = { id: '1', nameAr: 'أسرة محمود', familyNumber: 'BEN_0001', status: 'Active', isActive: true, membersCount: 3, registeredOn: '2026-01-05', phone: '01000000000', priority: null, mergedInto: null };
const RETURN = '/beneficiaries?f.status=Active&page=2';

describe('BeneficiaryProfilePage: the top', () => {
  let fixture: ComponentFixture<BeneficiaryProfilePage>;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const at = (testId: string, inside = ''): Element | null => el().querySelector(`${inside} [data-testid="${testId}"]`);
  const settle = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
  };

  /** The page with the real top; the tabs and windows under it stay plain elements. */
  function setup(may: boolean): HttpTestingController {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => may } },
        {
          provide: ActivatedRoute,
          useValue: (() => {
            const [paramMap, queryParamMap] = [convertToParamMap({ id: '1' }), convertToParamMap({ returnUrl: RETURN })];
            return { paramMap: of(paramMap), queryParamMap: of(queryParamMap), snapshot: { paramMap, queryParamMap } };
          })(),
        },
      ],
    });
    TestBed.overrideComponent(BeneficiaryProfilePage, {
      set: { imports: [AmsButton, AmsConfirmDialog, AmsContactLinks, AmsLoadError, AmsPill, AmsRecordTop, RouterLink], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
    });
    fixture = TestBed.createComponent(BeneficiaryProfilePage);
    fixture.detectChanges();
    return TestBed.inject(HttpTestingController);
  }

  it('shows the name, the pills, the line and the buttons, each in its place, and goes back to the list with its filters', async () => {
    const http = setup(true);
    expect(at('beneficiary-profile')).toBeNull();
    expect(at('profile-need-add')).toBeNull();
    http.expectOne('/api/families/1').flush(FAMILY);
    http.expectOne('/api/families/1/lendings/summary').flush({ openUnits: 2, overdueUnits: 1, openEndedUnits: 0 });
    await settle();
    expect(at('beneficiary-profile')).not.toBeNull();
    expect(at('record-name')!.textContent).toBe('أسرة محمود');
    expect(at('record-back')!.getAttribute('href')).toBe(RETURN);
    for (const pill of ['profile-status', 'profile-lending-chip', 'profile-lending-overdue']) expect(at(pill, '.ams-top__title'), pill).not.toBeNull();
    expect(at('profile-lending-chip')!.getAttribute('href')).toBe('/beneficiaries/1/lendings');
    expect(el().querySelector('.ams-top__meta')!.textContent).toContain('BEN_0001');
    expect(at('contact-call', '.ams-top__meta')).not.toBeNull();
    expect(at('profile-need-add', '.ams-top__main')).not.toBeNull();
    const others = [...el().querySelectorAll('.ams-top__actions > :not(.ams-top__main)')].map((e) => e.getAttribute('data-testid') ?? e.localName);
    expect(others).toEqual(['family-status-open', 'app-family-export', 'profile-more']);
  });

  it('leaves the main button place empty for who may only read', async () => {
    const http = setup(false);
    http.expectOne('/api/families/1').flush(FAMILY);
    await settle();
    expect(at('beneficiary-profile')).not.toBeNull();
    expect(el().querySelector('.ams-top__main')!.matches(':empty')).toBe(true);
    expect(at('family-status-open')).toBeNull();
    expect(at('profile-more')).toBeNull();
  });

  it('keeps the way back, and offers nothing else, for a family that can not be shown', async () => {
    const http = setup(true);
    http.expectOne('/api/families/1').flush(null, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(el().textContent).toContain('غير موجود أو خارج نطاقك.');
    expect(at('record-back')!.getAttribute('href')).toBe(RETURN);
    expect(at('record-name')!.textContent).toBe('—');
    expect(el().querySelectorAll('.ams-top__actions ams-button').length).toBe(0);
  });

  it('a failed read says so, and «إعادة المحاولة» reads the family again', async () => {
    const http = setup(true);
    http.expectOne('/api/families/1').flush('no', { status: 500, statusText: 'Server Error' });
    await settle();
    expect(el().querySelector('ams-load-error')?.textContent).toContain('تعذّر تحميل بيانات الأسرة.');
    expect(el().querySelector('ams-loading')).toBeNull();

    el().querySelector<HTMLButtonElement>('[data-testid="load-retry"] button')!.click();
    await settle();
    http.expectOne('/api/families/1').flush(FAMILY);
    await settle();
    expect(el().querySelector('ams-load-error')).toBeNull();
    expect(at('beneficiary-profile')).not.toBeNull();
  });
});
