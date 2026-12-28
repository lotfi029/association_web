import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Location } from '@angular/common';
import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router, withRouterConfig } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { leaveGuard } from '@core/router/leave-guard';
import { AmsButton } from '@ui/button/button';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { choosePlace } from './family-create';
import { FamilyCreatePage } from './family-create-page';
import { FamilyCreateStore } from './family-create-store';

@Component({ template: '' })
class Blank {}

describe('FamilyCreatePage: leaving and saving', () => {
  let fixture: ComponentFixture<unknown>;
  let store: FamilyCreateStore;
  const at = (testId: string, inside = ''): HTMLElement | null => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(`${inside} [data-testid="${testId}"]`);
  const url = (): string => TestBed.inject(Router).url;
  /** Not `whenStable`: the member lookups stay unanswered here. */
  const settle = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
  };
  const press = async (target: HTMLElement | null): Promise<void> => {
    (target!.querySelector('button') ?? target!).click();
    await settle();
  };
  const type = (): void => {
    store.setPerson(-1, { ...store.head(), fullNameAr: 'سعاد محمد' });
    fixture.detectChanges();
  };

  /** The page with the real top; the cards and forms under it stay plain elements. */
  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        // As `app.pages.ts` and `app.config.ts` have them.
        provideRouter(
          [{ path: 'beneficiaries/new', component: FamilyCreatePage, canDeactivate: [leaveGuard] }, ...['home', 'beneficiaries', 'kitchen', 'login'].map((path) => ({ path, component: Blank }))],
          withRouterConfig({ canceledNavigationResolution: 'computed' }),
        ),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => false } },
        { provide: ErrorDisplayService, useValue: { messageFor: () => 'رسالة الخادم' } },
      ],
    });
    TestBed.overrideComponent(FamilyCreatePage, { set: { imports: [AmsButton, AmsRecordTop], schemas: [CUSTOM_ELEMENTS_SCHEMA] } });
    TestBed.inject(Router).initialNavigation();
    const harness = await RouterTestingHarness.create('/home');
    await harness.navigateByUrl('/beneficiaries');
    await harness.navigateByUrl('/beneficiaries/new');
    store = TestBed.inject(FamilyCreateStore);
    fixture = harness.fixture;
    await settle();
  });

  it('leaves at once when nothing was typed', async () => {
    await press(at('new-family-cancel'));
    expect(url()).toBe('/beneficiaries');
  });

  it('leaves by the way back when nothing was typed', async () => {
    await press(at('record-back'));
    expect(url()).toBe('/beneficiaries');
  });

  for (const way of ['new-family-cancel', 'record-back']) {
    it(`asks first when something was typed (${way}): the question takes the buttons' place`, async () => {
      type();
      await press(at(way));
      expect(url()).toBe('/beneficiaries/new');
      expect(at('new-family-drop', '.ams-top__main')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('.ams-top__main [role="alert"]').textContent).toBe('تجاهل ما كتبته؟');
      expect(at('new-family-save')).toBeNull();
      expect(at('new-family-cancel')).toBeNull();
    });
  }

  it('«متابعة الكتابة» brings the buttons back with what was typed', async () => {
    type();
    await press(at('new-family-cancel'));
    await press(at('new-family-stay'));
    expect(at('new-family-drop')).toBeNull();
    expect(at('new-family-save', '.ams-top__main')).not.toBeNull();
    expect(at('new-family-cancel', '.ams-top__actions')).not.toBeNull();
    expect(store.head().fullNameAr).toBe('سعاد محمد');
    expect(url()).toBe('/beneficiaries/new');
  });

  it('the question takes the focus, on the button that keeps what was typed', async () => {
    type();
    void TestBed.inject(Router).navigateByUrl('/kitchen');
    await settle();
    expect(document.activeElement).toBe(at('new-family-stay')!.querySelector('button'));
  });

  it('a link of the menu asks, and «تجاهل» goes where it was going', async () => {
    type();
    void TestBed.inject(Router).navigateByUrl('/kitchen');
    await settle();
    expect([url(), at('new-family-drop') !== null]).toEqual(['/beneficiaries/new', true]);
    await press(at('new-family-drop'));
    expect(url()).toBe('/kitchen');
  });

  it('a second link takes the place of the first', async () => {
    type();
    for (const way of ['/kitchen', '/home']) {
      void TestBed.inject(Router).navigateByUrl(way);
      await settle();
    }
    await press(at('new-family-drop'));
    expect(url()).toBe('/home');
  });

  it('the browser\'s Back asks each time and never skips a page', async () => {
    const location = TestBed.inject(Location);
    type();
    for (let i = 0; i < 2; i++) {
      location.back();
      await settle();
      await settle();
      expect(at('new-family-drop')).not.toBeNull();
      await press(at('new-family-stay'));
      await settle();
      expect([url(), location.path(), store.head().fullNameAr]).toEqual(['/beneficiaries/new', '/beneficiaries/new', 'سعاد محمد']);
    }
    location.back();
    await settle();
    await settle();
    await press(at('new-family-drop'));
    expect([url(), location.path()]).toEqual(['/beneficiaries', '/beneficiaries']);
    location.back();
    await settle();
    await settle();
    expect(url()).toBe('/home');
  });

  it('nobody leaves while the family is being saved', async () => {
    type();
    store.busy.set(true);
    await TestBed.inject(Router).navigateByUrl('/kitchen');
    await settle();
    expect([url(), at('new-family-drop')]).toEqual(['/beneficiaries/new', null]);
  });

  it('the end of the session is not asked about', async () => {
    type();
    await TestBed.inject(Router).navigateByUrl('/login');
    expect(url()).toBe('/login');
  });

  it('«تجاهل» leaves', async () => {
    type();
    await press(at('new-family-cancel'));
    await press(at('new-family-drop'));
    expect(url()).toBe('/beneficiaries');
  });

  it('says a refusal beside the main button, which takes the focus, also after the question was answered', async () => {
    store.setPerson(-1, { ...store.head(), fullNameAr: 'سعاد محمد', nationalId: '29001011234567' });
    store.setFamily({ ...store.family(), caseTypeIds: ['t'] });
    choosePlace(store, { governorateId: 'g', governorateAr: 'المنيا', centerId: 'c', centerAr: 'ملوي', villageId: null, villageAr: null });
    fixture.detectChanges();
    await press(at('new-family-cancel'));
    await press(at('new-family-stay'));
    at('new-family-save')!.querySelector('button')!.click();
    TestBed.inject(HttpTestingController)
      .expectOne((r) => r.method === 'POST' && r.url === '/api/families')
      .flush({ title: 'Something.Else', detail: 'رسالة الخادم' }, { status: 409, statusText: 'Conflict' });
    await settle();
    await settle(); // the focus moves one timer after the answer
    expect(at('new-family-drop')).toBeNull();
    expect(at('new-family-error', '.ams-top__main')!.textContent).toBe('رسالة الخادم');
    const save = at('new-family-save')!.querySelector('button')!;
    expect(save.disabled).toBe(false);
    expect(document.activeElement).toBe(save);
  });

  it('a message about a field gives the focus to that field, not to a button', async () => {
    const field = document.createElement('div');
    field.innerHTML = '<button type="button">مسح</button><input /><p class="ams-fgroup__error">اسم الفرد مطلوب</p>';
    (fixture.nativeElement as HTMLElement).querySelector('.layout')!.append(field);
    await press(at('new-family-save'));
    await settle(); // the focus moves one timer after the press
    expect(at('new-family-error')).toBeNull();
    expect(document.activeElement).toBe(field.querySelector('input'));
  });
});
