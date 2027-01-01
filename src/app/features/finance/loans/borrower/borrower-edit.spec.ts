import { InteractivityChecker } from '@angular/cdk/a11y';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import type { BorrowerItem } from '@data/finance/models/loan-setup.model';
import { AmsDrawer } from '@ui/drawer/drawer';
import { TypedWork } from '@ui/overlay/typed-work';
import { BorrowerEdit } from './borrower-edit';

const BORROWER: BorrowerItem = {
  id: 'b1', fullName: 'مستفيد تجربة', nationalId: '20000000000001', phone: null, centerId: 'c1', centerNameAr: 'مركز أول', villageId: 'v1',
  villageNameAr: 'قرية أولى', familyId: 'family-1', notes: 'ملاحظة', isActive: true, loanCount: 1, openLoanCount: 1,
};
const ONE = '/api/finance/borrowers/b1';
const CENTERS = [
  { id: 'c1', nameAr: 'مركز أول', isActive: true },
  { id: 'c2', nameAr: 'مركز ثان', isActive: true },
  { id: 'c9', nameAr: 'مركز موقوف', isActive: false },
];
const village = (id: string, centerId: string, nameAr: string, isActive = true) => ({ id, centerId, centerNameAr: '', nameAr, isActive });
const VILLAGES = [
  village('v1', 'c1', 'قرية أولى'), village('v2', 'c2', 'قرية ثانية'), village('v3', 'c2', 'قرية ثالثة'), village('v4', 'c2', 'قرية موقوفة', false),
  village('v9', 'c9', 'قرية المركز الموقوف', false),
];

@Component({
  imports: [AmsDrawer, BorrowerEdit],
  template: `
    <ams-drawer sizeKey="spec-loan" [open]="outer()" title="القرض" (closed)="outer.set(false)">
      <button id="opener" type="button" (click)="id.set('b1')">افتح</button>
    </ams-drawer>
    <app-borrower-edit [borrowerId]="id()" (closed)="onClosed()" (saved)="onSaved()" />
  `,
})
class Host {
  readonly outer = signal(false);
  readonly id = signal<string | null>(null);
  saves = 0;
  closes = 0;
  onSaved(): void {
    this.saves++;
  }
  onClosed(): void {
    this.closes++;
    this.id.set(null);
  }
}

describe('app-borrower-edit', () => {
  let fixture: ComponentFixture<Host>;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    const focusable = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, employeeId: () => null } },
        { provide: InteractivityChecker, useValue: { isFocusable: focusable, isTabbable: focusable, isVisible: () => true, isDisabled: () => false } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Host);
  });

  const host = () => fixture.componentInstance;
  const root = () => fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const byId = (id: string) => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const button = (id: string) => byId(id)!.querySelector('button')!;
  const group = (label: string) => [...root().querySelectorAll('.ams-fgroup')].find((g) => words(g.querySelector('label')) === label)!;
  const box = (label: string) => group(label).querySelector<HTMLInputElement | HTMLSelectElement>('input, textarea, select')!;
  const options = (label: string) => [...group(label).querySelectorAll('option')].filter((o) => o.value).map(words);
  const type = async (label: string, value: string): Promise<void> => {
    const el = box(label);
    el.value = value;
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input'));
    await settle();
  };
  const press = async (el: HTMLElement): Promise<void> => {
    el.click();
    await settle();
  };
  const escape = async (): Promise<void> => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
  };
  /** Answers the borrower's read and, the first time, the centres and villages. */
  const answer = async (over: Partial<BorrowerItem> = {}): Promise<void> => {
    http.match((r) => r.url === '/api/finance/loans/centers').forEach((r) => r.flush(CENTERS));
    http.match((r) => r.url === '/api/finance/loans/villages').forEach((r) => r.flush(VILLAGES));
    http.match((r) => r.url === '/api/finance/loans/projects').forEach((r) => r.flush([]));
    http.expectOne({ method: 'GET', url: ONE }).flush({ borrower: { ...BORROWER, ...over }, status: 'NoFunding', loans: [] });
    await settle();
  };
  const open = async (over: Partial<BorrowerItem> = {}): Promise<void> => {
    host().id.set('b1');
    await settle();
    await answer(over);
  };
  const noContent = { status: 204, statusText: 'No Content' };

  it('«حفظ المستفيد» waits for a change, and for a valid form', async () => {
    await open();
    expect(button('borrower-save').disabled).toBe(true);
    await type('تليفون', '01000000000');
    expect(button('borrower-save').disabled).toBe(false);
    await type('تليفون', '');
    expect(button('borrower-save').disabled).toBe(true);

    await type('الرقم القومي', '2000000000000');
    expect(words(byId('borrower-nid-message'))).toBe('الرقم القومي 14 رقمًا (الآن 13)');
    expect(button('borrower-save').disabled).toBe(true);
    await type('الرقم القومي', '20000000000002');
    expect(byId('borrower-nid-message')).toBeNull();
    expect(button('borrower-save').disabled).toBe(false);

    for (const [label, tooLong] of [['الاسم', 151], ['تليفون', 21], ['ملاحظات', 501]] as const) {
      const before = box(label).value;
      await type(label, '1'.repeat(tooLong));
      expect(button('borrower-save').disabled, label).toBe(true);
      await type(label, before);
    }
    await type('الاسم', '  ');
    expect(button('borrower-save').disabled).toBe(true);
  });

  it('sends the family back as it was read, tells the opener, then closes', async () => {
    await open();
    await type('تليفون', ' 01000000000 ');
    await press(button('borrower-save'));
    const put = http.expectOne({ method: 'PUT', url: ONE });
    expect(put.request.body).toEqual({
      fullName: 'مستفيد تجربة', nationalId: '20000000000001', phone: '01000000000', centerId: 'c1', villageId: 'v1', familyId: 'family-1', notes: 'ملاحظة',
    });
    put.flush(null, noContent);
    await settle();
    expect([host().saves, host().closes]).toEqual([1, 1]);
    expect(byId('borrower-edit')).toBeNull();
  });

  it('a national ID already used is refused under its field, and the window stays', async () => {
    await open();
    await type('الرقم القومي', '20000000000002');
    await press(button('borrower-save'));
    const detail = 'الرقم القومي مسجل لمستفيد آخر.';
    http.expectOne({ method: 'PUT', url: ONE }).flush({ title: 'Loan.NationalIdTaken', status: 409, detail, borrowerId: 'b2' }, { status: 409, statusText: 'Conflict' });
    await settle();
    expect(words(group('الرقم القومي').querySelector('[data-field-error]'))).toBe(detail);
    expect(box('الرقم القومي').getAttribute('aria-invalid')).toBe('true');
    expect(byId('borrower-error')).toBeNull();
    expect([host().saves, host().closes]).toEqual([0, 0]);
    await type('الرقم القومي', '20000000000003');
    expect(group('الرقم القومي').querySelector('[data-field-error]')).toBeNull();
  });

  it('any other refusal is shown beside the buttons', async () => {
    await open();
    await type('تليفون', '01000000000');
    await press(button('borrower-save'));
    http.expectOne({ method: 'PUT', url: ONE }).flush({ title: 'Loan.VillageNotInCenter', status: 409, detail: '' }, { status: 409, statusText: 'Conflict' });
    await settle();
    expect(words(byId('borrower-error'))).toContain('القرية لا تتبع المركز المختار');
    expect(box('تليفون').value).toBe('01000000000');
  });

  it('another centre clears the village and offers only its own active ones', async () => {
    await open();
    // The field offers «— اختر —» only while nothing is chosen.
    expect(words(group('القرية'))).not.toContain('— اختر —');
    expect(options('القرية')).toEqual(['قرية أولى']);
    await type('المركز', 'c2');
    expect(words(group('القرية'))).toContain('— اختر —');
    expect(options('القرية')).toEqual(['قرية ثانية', 'قرية ثالثة']);
    expect(button('borrower-save').disabled).toBe(true);
    await type('القرية', 'v3');
    expect(button('borrower-save').disabled).toBe(false);
  });

  it('a stopped centre and village of the borrower stay chosen, so a phone number can be saved', async () => {
    await open({ centerId: 'c9', centerNameAr: 'مركز موقوف', villageId: 'v9', villageNameAr: 'قرية المركز الموقوف' });
    expect(options('المركز')).toEqual(['مركز موقوف', 'مركز أول', 'مركز ثان']);
    expect(box('المركز').value).toBe('c9');
    expect(box('القرية').value).toBe('v9');
    await type('تليفون', '01000000000');
    await press(button('borrower-save'));
    expect(http.expectOne({ method: 'PUT', url: ONE }).request.body).toMatchObject({ centerId: 'c9', villageId: 'v9' });
  });

  it('«إيقاف» asks first; the status changes and what is typed stays', async () => {
    await open();
    await type('تليفون', '01000000000');
    await press(button('borrower-toggle'));
    const dialog = root().querySelector('.ams-confirm-dialog')!;
    expect(words(dialog)).toContain('لا يأخذ قرضًا جديدًا');
    http.expectNone(`${ONE}/status`);
    await press([...dialog.querySelectorAll('button')].find((b) => words(b) === 'إيقاف المستفيد')!);
    const post = http.expectOne({ method: 'POST', url: `${ONE}/status` });
    expect(post.request.body).toEqual({ isActive: false });
    post.flush(null, noContent);
    await settle();
    expect(words(byId('borrower-status')!.querySelector('ams-pill'))).toBe('غير نشط');
    expect(words(button('borrower-toggle'))).toBe('تفعيل');
    expect(root().querySelector('.ams-confirm-dialog')).toBeNull();
    expect(box('تليفون').value).toBe('01000000000');
    expect(button('borrower-save').disabled).toBe(false);
    expect([host().saves, host().closes]).toEqual([1, 0]);

    await press(button('borrower-toggle'));
    expect(root().querySelector('.ams-confirm-dialog')).toBeNull();
    expect(http.expectOne({ method: 'POST', url: `${ONE}/status` }).request.body).toEqual({ isActive: true });
  });

  it('closing with something unsaved asks first', async () => {
    await open();
    await type('تليفون', '01000000000');
    expect(TestBed.inject(TypedWork).any()).toBe(true);
    await press(byId('drawer-close')!);
    expect(words(byId('borrower-discard'))).toContain('تجاهل التغييرات؟');
    expect(host().closes).toBe(0);
    await press([...byId('borrower-discard')!.querySelectorAll('button')].find((b) => words(b) === 'تجاهل')!);
    expect(host().closes).toBe(1);
    expect(byId('borrower-edit')).toBeNull();
  });

  it('over another window, Escape closes this one only and the focus goes back to what opened it', async () => {
    host().outer.set(true);
    await settle();
    const opener = root().querySelector<HTMLButtonElement>('#opener')!;
    opener.focus();
    await press(opener);
    await answer();
    expect(byId('borrower-edit')).not.toBeNull();
    await escape();
    expect(byId('borrower-edit')).toBeNull();
    expect(host().outer()).toBe(true);
    expect(document.activeElement).toBe(opener);
    await escape();
    expect(host().outer()).toBe(false);
  });

  it('a failed read offers «إعادة المحاولة», which reads it again', async () => {
    host().id.set('b1');
    await settle();
    http.expectOne({ method: 'GET', url: ONE }).flush({ title: 'Loan.BorrowerNotFound', status: 404 }, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(words(byId('borrower-edit'))).toContain('تعذّر تحميل بيانات المستفيد.');
    expect(byId('borrower-save')).toBeNull();
    await press(byId('load-retry')!.querySelector('button')!);
    await answer();
    expect(box('الاسم').value).toBe('مستفيد تجربة');
  });
});
