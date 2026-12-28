import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CREATE_TYPES } from '@core/nav/create-types';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { EmployeesListPage } from '../list/employees-list';

const E = 'HR.Employees.';
const HR = [`${E}View`, `${E}Create`, `${E}GrantAccess`, `${E}AssignRoles`, 'Identity.Roles.View'];
const department = (id: string, nameAr: string, isActive = true) => ({ id, code: id, nameAr, managerId: null, managerName: null, isActive, employeeCount: 2 });
const DEPARTMENTS = [department('d1', 'الحسابات'), department('d2', 'الموارد البشرية'), department('d3', 'قسم موقوف', false)];
const detail = (id: string, firstNameAr: string, lastNameAr: string) => ({
  id,
  employeeNumber: `EMP_${id}`,
  firstNameAr,
  lastNameAr,
  nationalId: '29508142312345',
  email: null,
  phoneNumber: null,
  departmentId: 'd1',
  departmentNameAr: 'الحسابات',
  hireDate: '2026-02-01',
  dateOfBirth: '1995-08-14',
  terminationDate: null,
  employmentStatus: 'Active',
  hasSystemAccess: false,
  mustChangePassword: true,
  notes: null,
  lockoutEnd: null,
  address: null,
  mayManage: true,
});
const PEOPLE: Record<string, object> = { '0001': detail('0001', 'منى', 'السيد'), '0002': detail('0002', 'دعاء', 'رمضان') };
const ROWS = [{ id: '0001', employeeNumber: 'EMP_0001', fullNameAr: 'منى السيد', departmentNameAr: 'الحسابات', employmentStatus: 'Active', hasSystemAccess: false, roleNamesAr: [] }];

const words = (e: Element | null | undefined): string =>
  (e?.textContent ?? '')
    .replace(/\p{Bidi_Control}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

/** «الموظفون» with its real windows; only the API is faked. */
async function open(held: readonly string[] = HR, url = '/employees') {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([{ path: 'employees', component: EmployeesListPage, providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }] }]),
      { provide: PermissionService, useValue: { employeeId: signal('me'), has: (p: string) => held.includes(p) } },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  const root = harness.fixture.nativeElement as HTMLElement;
  let listReads = 0;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const r of http.match((q) => q.method === 'GET')) {
        if (r.cancelled) continue;
        const path = r.request.url;
        if (path === '/api/employees') {
          if (r.request.params.get('pageSize') !== '1') listReads++;
          r.flush({ items: ROWS, totalCount: 1 });
        } else if (path === '/api/departments/lookup') r.flush(DEPARTMENTS);
        else if (path.endsWith('/roles')) r.flush([]);
        else r.flush(PEOPLE[path.split('/').at(-1)!]);
      }
    }
    harness.detectChanges();
  };
  await settle();

  const dialog = (): HTMLElement | null => root.querySelector('[role="dialog"]');
  const press = async (name: string): Promise<void> => {
    const found = [...root.querySelectorAll<HTMLElement>('button')].filter((b) => (b.getAttribute('aria-label') ?? words(b)) === name).at(-1);
    if (!found) throw new Error(`no button «${name}»`);
    found.click();
    await settle();
  };
  const fields = (): HTMLElement[] => [...(dialog()?.querySelectorAll<HTMLElement>('.ams-fgroup') ?? [])];
  const labels = (): string[] => fields().map((f) => words(f.querySelector('label')));
  const control = (label: string): HTMLInputElement => {
    const found = fields().find((f) => words(f.querySelector('label')) === label);
    if (!found) throw new Error(`no field «${label}» among ${labels().join(' | ')}`);
    return found.querySelector<HTMLInputElement>('input, select, textarea')!;
  };
  const type = async (label: string, value: string): Promise<void> => {
    const box = control(label);
    box.value = value;
    box.dispatchEvent(new Event(box.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    await settle();
  };
  /** What is wrong with each field, as written beside it. */
  const wrong = (): Record<string, string> =>
    Object.fromEntries(
      fields()
        .filter((f) => f.querySelector('[data-field-error]'))
        .map((f) => [words(f.querySelector('label')), words(f.querySelector('[data-field-error]'))]),
    );
  const fill = async (): Promise<void> => {
    await type('الاسم الأول', ' دعاء ');
    await type('اسم العائلة', 'رمضان');
    await type('الرقم القومي', '29508142312345');
    await type('القسم', 'd1');
    await type('تاريخ التعيين', '01/02/2026');
  };
  const posts = () => http.match((q) => q.method === 'POST');
  return { root, settle, press, labels, control, type, wrong, fill, posts, dialog, reads: () => listReads, text: () => words(dialog()) };
}

describe('«موظف جديد»', () => {
  beforeEach(() => {
    window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => TestBed.resetTestingModule());

  it('asks for the name, national number, department and hire date; the rest comes with «المزيد من التفاصيل»', async () => {
    const { press, labels, text, dialog, control } = await open();
    await press('موظف جديد');
    expect(words(dialog()?.querySelector('h2'))).toBe('موظف جديد');
    const asked = ['الاسم الأول', 'اسم العائلة', 'الرقم القومي', 'القسم', 'تاريخ التعيين'];
    expect(labels()).toEqual(asked);
    expect(text()).toContain('الرقم الوظيفي يُعطى تلقائيًا بعد الحفظ');
    expect([...control('القسم').querySelectorAll('option')].map(words)).toEqual(['اختر القسم', 'الحسابات', 'الموارد البشرية']);
    await press('المزيد من التفاصيل');
    expect(labels()).toEqual([...asked, 'البريد الإلكتروني', 'الهاتف', 'العنوان', 'ملاحظات']);
    expect(text()).toContain('يلزم فقط لمن سيدخل النظام');
  });

  it('reads the birth date from the national number while it is typed, also in Arabic digits, and says what is wrong with a full one', async () => {
    const { root, press, type } = await open();
    await press('موظف جديد');
    const note = (): string => words(root.querySelector('[data-testid="emp-birth-note"]'));
    expect(note()).toBe('14 رقمًا، ومنه يُؤخذ تاريخ الميلاد');
    await type('الرقم القومي', '2950814231234');
    expect(note()).toBe('14 رقمًا، ومنه يُؤخذ تاريخ الميلاد');
    await type('الرقم القومي', '29508142312345');
    expect(note()).toBe('تاريخ الميلاد 14/08/1995');
    await type('الرقم القومي', '٣٠١٠٢٠٣٢٣١٢٣٤٥');
    expect(note()).toBe('تاريخ الميلاد 03/02/2001');
    await type('الرقم القومي', '29513142312345');
    expect(note()).toBe('تاريخ الميلاد داخل الرقم غير صحيح');
  });

  it('names each missing or wrong field beside it, sends nothing, and takes the words back when the field is mended', async () => {
    const { press, type, wrong, posts, control } = await open();
    await press('موظف جديد');
    await type('تاريخ التعيين', '');
    await press('حفظ الموظف');
    expect(wrong()).toEqual({
      'الاسم الأول': 'اكتب الاسم الأول.',
      'اسم العائلة': 'اكتب اسم العائلة.',
      'الرقم القومي': 'الرقم القومي 14 رقمًا، ويبدأ بتاريخ ميلاد صحيح.',
      القسم: 'اختر القسم.',
      'تاريخ التعيين': 'اكتب تاريخ التعيين يوم/شهر/سنة.',
    });
    expect(document.activeElement).toBe(control('الاسم الأول'));
    await type('الاسم الأول', 'دعاء');
    await type('اسم العائلة', '   ');
    await type('الرقم القومي', '123');
    await type('القسم', 'd2');
    await type('تاريخ التعيين', '01/02/2026');
    expect(wrong()).toEqual({});
    await press('المزيد من التفاصيل');
    await type('البريد الإلكتروني', 'خطأ');
    await press('حفظ الموظف');
    const left = { 'اسم العائلة': 'اكتب اسم العائلة.', 'الرقم القومي': 'الرقم القومي 14 رقمًا، ويبدأ بتاريخ ميلاد صحيح.', 'البريد الإلكتروني': 'البريد الإلكتروني غير صحيح.' };
    expect(wrong()).toEqual(left);
    // The same mistake again is said again.
    await type('الرقم القومي', '1234');
    await press('حفظ الموظف');
    expect(wrong()).toEqual(left);
    await type('الرقم القومي', '29508149912345');
    await press('حفظ الموظف');
    expect(wrong()['الرقم القومي']).toBe('كود المحافظة داخل الرقم غير صحيح');
    expect(posts()).toHaveLength(0);
  });

  it('says beside its field what the server refuses, and keeps the window with what was typed', async () => {
    const { press, type, wrong, posts, control, fill, settle, text } = await open();
    await press('موظف جديد');
    await fill();
    await press('المزيد من التفاصيل');
    await type('البريد الإلكتروني', 'doaa@example.org');
    const refuse = async (status: number, body: object): Promise<void> => {
      await press('حفظ الموظف');
      const calls = posts();
      expect(calls).toHaveLength(1);
      calls[0].flush({ status, ...body }, { status, statusText: 'x' });
      await settle();
    };
    await refuse(409, { title: 'Employee.NationalIdTaken', detail: 'x' });
    expect(wrong()).toEqual({ 'الرقم القومي': 'هذا الرقم القومي مستخدم بالفعل من قِبل موظف آخر.' });
    expect(document.activeElement).toBe(control('الرقم القومي'));
    expect(control('الاسم الأول').value).toBe(' دعاء ');
    await refuse(409, { title: 'Employee.EmailTaken', detail: 'x' });
    expect(wrong()).toEqual({ 'البريد الإلكتروني': 'البريد الإلكتروني مستخدم بالفعل لموظف آخر.' });
    await refuse(400, { title: 'Validation', errors: { FirstNameAr: ['الاسم أطول من المسموح.'], PhoneNumber: ['الهاتف أطول من المسموح.'] } });
    expect(wrong()).toEqual({ 'الاسم الأول': 'الاسم أطول من المسموح.', الهاتف: 'الهاتف أطول من المسموح.' });
    // About no field of the window: said under them.
    await refuse(409, { title: 'Employee.Other', detail: 'جملة الخادم.' });
    expect(wrong()).toEqual({});
    expect(text()).toContain('جملة الخادم.');
  });

  it('shows every sentence of a refusal: beside its field, and under them all what has no field in the window', async () => {
    const { root, press, wrong, posts, fill, settle } = await open();
    await press('موظف جديد');
    await fill();
    const refuse = async (errors: Record<string, string[]>): Promise<void> => {
      await press('حفظ الموظف');
      posts()[0].flush({ status: 400, title: 'Validation', errors }, { status: 400, statusText: 'x' });
      await settle();
    };
    const under = (): string => words(root.querySelector('.create-form__error'));
    await refuse({ FirstNameAr: ['الاسم أطول من المسموح.', 'الاسم فيه رموز.'], DateOfBirth: ['تاريخ الميلاد غير مقبول.'] });
    expect(wrong()).toEqual({ 'الاسم الأول': 'الاسم أطول من المسموح. الاسم فيه رموز.' });
    expect(under()).toBe('تاريخ الميلاد غير مقبول.');
    // The e-mail has no field until «المزيد من التفاصيل».
    await refuse({ LastNameAr: ['اسم العائلة أطول من المسموح.'], Email: ['البريد غير مقبول.'] });
    expect(wrong()).toEqual({ 'اسم العائلة': 'اسم العائلة أطول من المسموح.' });
    expect(under()).toBe('البريد غير مقبول.');
    await refuse({ LastNameAr: ['اسم العائلة أطول من المسموح.'] });
    expect(under()).toBe('');
  });

  it('an answer that never came: says that the person may have been added and where to look, and the list is read again', async () => {
    const { root, press, posts, fill, settle, reads, control } = await open();
    await press('موظف جديد');
    await fill();
    const before = reads();
    await press('حفظ الموظف');
    posts()[0].error(new ProgressEvent('error'));
    await settle();
    expect(words(root.querySelector('.create-form__error'))).toBe('انقطع الاتصال قبل وصول الرد، وقد يكون ملف الموظف أُنشئ. راجع قائمة الموظفين قبل المحاولة مرة أخرى.');
    expect(control('الاسم الأول').value).toBe(' دعاء ');
    expect(reads()).toBe(before + 1);
  });

  it('saves without an employee number, reads the list again and opens the person at «الدخول والأدوار»; another person opens at «الملف»', async () => {
    const { root, press, type, fill, posts, settle, dialog, reads } = await open();
    await press('موظف جديد');
    await fill();
    await type('الرقم القومي', '٢٩٥٠٨١٤٢٣١٢٣٤٥');
    await press('المزيد من التفاصيل');
    await type('العنوان', 'سنورس');
    const before = reads();
    await press('حفظ الموظف');
    const calls = posts();
    expect(calls.map((c) => [c.request.url, c.request.body])).toEqual([
      [
        '/api/employees',
        { firstNameAr: 'دعاء', lastNameAr: 'رمضان', nationalId: '29508142312345', departmentId: 'd1', hireDate: '2026-02-01', email: null, phoneNumber: null, address: 'سنورس', notes: null, dateOfBirth: null },
      ],
    ]);
    calls[0].flush({ id: '0002' }, { status: 201, statusText: 'Created' });
    await settle();
    const tab = (): string => words(root.querySelector('[role="tab"][aria-selected="true"]'));
    expect(TestBed.inject(Router).url).toBe('/employees?open=0002');
    expect(root.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(words(dialog()?.querySelector('h2'))).toBe('دعاء رمضان');
    expect(tab()).toBe('الدخول والأدوار');
    expect(reads()).toBe(before + 1);

    await press('إغلاق');
    expect(dialog()).toBeNull();
    for (const [id, name] of [['0001', 'منى السيد'], ['0002', 'دعاء رمضان']]) {
      await TestBed.inject(Router).navigateByUrl(`/employees?open=${id}`);
      await settle();
      expect(words(dialog()?.querySelector('h2'))).toBe(name);
      expect(tab()).toBe('الملف');
    }
  });

  it('opens from every shortcut to it, and only for who may add a person', async () => {
    const shortcut = CREATE_TYPES.find((t) => t.id === 'employee')!;
    const url = `${shortcut.path}?${new URLSearchParams(shortcut.query as Record<string, string>)}`;
    const may = await open(HR, url);
    expect(words(may.dialog()?.querySelector('h2'))).toBe('موظف جديد');
    TestBed.resetTestingModule();
    const mayNot = await open([`${E}View`], url);
    expect(mayNot.dialog()).toBeNull();
    expect([...mayNot.root.querySelectorAll('button')].map(words)).not.toContain('موظف جديد');
  });

  it('asks before what was typed is dropped, and closes at once when nothing was', async () => {
    const { press, type, dialog, text } = await open();
    await press('موظف جديد');
    await press('إلغاء');
    expect(dialog()).toBeNull();
    await press('موظف جديد');
    await type('الاسم الأول', 'دعاء');
    await press('إلغاء');
    expect(text()).toContain('تجاهل التغييرات؟');
    await press('تجاهل');
    expect(dialog()).toBeNull();
    await press('موظف جديد');
    expect(text()).not.toContain('تجاهل التغييرات؟');
  });
});

describe('the windows of «الموظفون» on a phone', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('innerWidth', 390);
    window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  it.each([
    ['موظف جديد', 'موظف جديد', 'حفظ الموظف'],
    ['تصفية', 'تصفية الموظفين', 'تطبيق'],
  ])('«%s» fills the screen, with its main button in the foot', async (opener, title, main) => {
    const { press, dialog } = await open();
    await press(opener);
    expect(words(dialog()?.querySelector('h2'))).toBe(title);
    expect(dialog()!.style.getPropertyValue('--win-h')).toBe('100dvh');
    expect(dialog()!.querySelector('[role="separator"]')).toBeNull();
    expect(words(dialog()!.querySelector('.ams-drawer__foot button'))).toBe(main);
  });
});
