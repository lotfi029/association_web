import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import type { DepartmentSummary } from '../models/department.model';
import { DepartmentsPage } from './departments-page';

const DEPARTMENT = { id: 'd1', code: 'ACC', nameAr: 'الحسابات', managerId: null, managerName: null, isActive: true } as DepartmentSummary;

describe('DepartmentsPage', () => {
  beforeEach(() => {
    window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  });

  const open = () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: PermissionService, useValue: { employeeId: signal('me'), has: () => true } }],
    });
    const fixture = TestBed.createComponent(DepartmentsPage);
    const el = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r));
      }
      fixture.detectChanges();
    };
    const press = (name: string): void => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!.click();
    const read = () => http.expectOne((r) => r.method === 'GET' && r.url === '/api/departments');
    return { el, http, settle, press, read, text: () => (el.textContent ?? '').replace(/\s+/g, ' ') };
  };

  it('a failed read says so and is read again, and is not told as an association without departments', async () => {
    const { settle, press, read, text } = open();
    await settle();
    read().flush(null, { status: 500, statusText: 'x' });
    await settle();
    expect(text()).toContain('تعذّر تحميل القائمة.');
    expect(text()).not.toContain('لا توجد أقسام.');
    press('إعادة المحاولة');
    await settle();
    read().flush([DEPARTMENT]);
    await settle();
    expect(text()).toContain('الحسابات');
    expect(text()).not.toContain('تعذّر');
  });

  it('a failed read says it in the words of the server when it sent some, with no hint of ours beside them', async () => {
    const { el, settle, press, read, text } = open();
    await settle();
    read().flush({ type: 'x', title: 'Some.NewCode', status: 500, detail: 'تعذّر الوصول إلى قاعدة البيانات.' }, { status: 500, statusText: 'x' });
    await settle();
    expect(el.querySelector('ams-load-error')?.textContent).toContain('تعذّر الوصول إلى قاعدة البيانات.');
    expect(text()).not.toContain('تعذّر تحميل القائمة.');
    expect(text()).not.toContain('تحقق من الاتصال');
    expect(text()).not.toContain('لا توجد أقسام.');
    expect(el.querySelector('.org-root')).toBeNull();
    press('إعادة المحاولة');
    await settle();
    read().flush([DEPARTMENT]);
    await settle();
    expect(el.querySelectorAll('.org-card')).toHaveLength(1);
    expect(el.querySelector('ams-load-error')).toBeNull();
  });

  it('a failed read with no words of the server keeps our sentence and our hint', async () => {
    const { settle, read, text } = open();
    await settle();
    read().flush(null, { status: 500, statusText: 'x' });
    await settle();
    expect(text()).toContain('تعذّر تحميل القائمة.');
    expect(text()).toContain('تحقق من الاتصال');
  });

  it('the cards stay in sight while they are read again after a change', async () => {
    const { el, http, settle, press, read } = open();
    await settle();
    read().flush([DEPARTMENT]);
    await settle();
    press('إلغاء التفعيل');
    http.expectOne((r) => r.url.startsWith('/api/departments/d1')).flush(null);
    await settle();
    const again = read();
    expect(el.querySelectorAll('.org-card')).toHaveLength(1);
    again.flush([{ ...DEPARTMENT, isActive: false }]);
    await settle();
    expect(el.querySelector('.org-card')?.textContent).toContain('غير نشط');
  });

  it('while they are read the page has its shape: the root, the heading, and the loading in the place of the cards', async () => {
    const { el, settle, read, text } = open();
    await settle();
    const root = el.querySelector('.org-root')!;
    expect(root.textContent).toContain('—');
    expect(text()).toContain('الأقسام التابعة');
    expect(el.querySelector('ams-loading')).not.toBeNull();
    expect(text()).not.toContain('لا توجد أقسام.');
    read().flush([DEPARTMENT]);
    await settle();
    expect(el.querySelector('.org-root')).toBe(root);
    expect(root.textContent).toContain('1');
    expect(el.querySelector('ams-loading')).toBeNull();
  });

  describe('its windows', () => {
    const REFUSED = { status: 409, statusText: 'x' };
    const window_ = (el: HTMLElement): HTMLElement => el.querySelector<HTMLElement>('[role="dialog"]')!;
    /** What stands under a field. */
    const under = (el: HTMLElement, label: string): string | undefined =>
      [...window_(el).querySelectorAll('ams-field')].find((f) => f.querySelector('label')?.textContent === label)!.querySelector('[data-field-error]')?.textContent?.trim();
    /** What stands at the end of the form, about no field. */
    const atEnd = (el: HTMLElement): (string | undefined)[] => [...window_(el).querySelectorAll('[role="alert"]')].map((e) => e.textContent?.trim());
    const type = (el: HTMLElement, label: string, value: string): void => {
      const input = [...window_(el).querySelectorAll('ams-field')].find((f) => f.querySelector('label')?.textContent === label)!.querySelector('input')!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    const ready = async () => {
      const o = open();
      await o.settle();
      o.read().flush([DEPARTMENT]);
      await o.settle();
      return o;
    };

    it.each([
      ['قسم جديد', 'POST'],
      ['تعديل', 'PUT'],
    ])('«%s» says what is wrong under its field, and at its end only what is about no field', async (button, method) => {
      const { el, http, settle, press } = await ready();
      press(button);
      await settle();
      type(el, 'الرمز', ' ');
      type(el, 'الاسم بالعربية', '');
      press('حفظ');
      await settle();
      expect([under(el, 'الرمز'), under(el, 'الاسم بالعربية'), atEnd(el)]).toEqual(['الرمز مطلوب.', 'الاسم بالعربية مطلوب.', []]);
      // Pressed again with nothing typed right, it is said again.
      type(el, 'الرمز', '  ');
      await settle();
      expect(under(el, 'الرمز')).toBeUndefined();
      press('حفظ');
      await settle();
      expect(under(el, 'الرمز')).toBe('الرمز مطلوب.');
      http.expectNone((r) => r.method === method);

      type(el, 'الرمز', 'FIN');
      type(el, 'الاسم بالعربية', 'المالية');
      const refuse = async (title: string): Promise<void> => {
        press('حفظ');
        await settle();
        http.expectOne((r) => r.method === method).flush({ type: 'x', title, status: 409, detail: 'رفض الخادم.' }, REFUSED);
        await settle();
      };
      await refuse('Department.CodeTaken');
      expect([under(el, 'الرمز'), atEnd(el)]).toEqual(['رمز القسم «FIN» مستخدم بالفعل.', []]);
      await refuse('Department.SomethingNew');
      expect([under(el, 'الرمز'), under(el, 'الاسم بالعربية'), atEnd(el)]).toEqual([undefined, undefined, ['رفض الخادم.']]);
    });

    it('the manager: the shared loading while the people are read, then a refusal under the field', async () => {
      const { el, http, settle, press } = await ready();
      press('تعيين مدير');
      await settle();
      expect(window_(el).querySelector('ams-loading')).not.toBeNull();
      http.expectOne('/api/departments/manager-candidates').flush([{ id: 'e1', employeeNumber: 'EMP_0001', name: 'منى السيد' }]);
      await settle();
      expect(window_(el).querySelector('ams-loading')).toBeNull();
      const refuse = async (title: string): Promise<void> => {
        press('حفظ');
        await settle();
        http.expectOne((r) => r.method === 'PUT').flush({ type: 'x', title, status: 409, detail: 'رفض الخادم.' }, REFUSED);
        await settle();
      };
      await refuse('Department.ManagerNotActive');
      expect([under(el, 'مدير القسم'), atEnd(el)]).toEqual(['المدير المختار ليس موظفاً نشطاً.', []]);
      await refuse('Department.SomethingNew');
      expect([under(el, 'مدير القسم'), atEnd(el)]).toEqual([undefined, ['رفض الخادم.']]);
    });

    describe('the manager, when the people fail to be read', () => {
      const MANAGED = { ...DEPARTMENT, managerId: 'e2', managerName: 'منى السيد' } as DepartmentSummary;
      const PEOPLE = [
        { id: 'e1', employeeNumber: 'EMP_0001', name: 'سارة محمود' },
        { id: 'e2', employeeNumber: 'EMP_0002', name: 'منى السيد' },
      ];
      const CANDIDATES = '/api/departments/manager-candidates';
      const save = (el: HTMLElement): HTMLButtonElement => [...window_(el).querySelectorAll('button')].find((b) => b.textContent?.trim() === 'حفظ')!;
      const chosen = (el: HTMLElement): string | undefined => window_(el).querySelector('select')?.selectedOptions[0]?.textContent?.trim();
      /** The window of a department that has a manager, its people not answered yet. */
      const opened = async () => {
        const o = open();
        await o.settle();
        o.read().flush([MANAGED]);
        await o.settle();
        o.press('تعيين مدير');
        await o.settle();
        return o;
      };

      it('says so with «إعادة المحاولة», offers no «بدون مدير» alone, and saves nothing', async () => {
        const { el, http, settle } = await opened();
        http.expectOne(CANDIDATES).flush(null, { status: 500, statusText: 'x' });
        await settle();
        expect(window_(el).querySelector('ams-load-error')?.textContent).toContain('تعذّر تحميل قائمة المرشحين.');
        expect(window_(el).querySelector('ams-load-error button')?.textContent?.trim()).toBe('إعادة المحاولة');
        expect(window_(el).querySelector('select')).toBeNull();
        expect(save(el).disabled).toBe(true);
        save(el).click();
        await settle();
        http.expectNone((r) => r.method === 'PUT');
      });

      it('read again and answered, the current manager is the one chosen and save sends them', async () => {
        const { el, http, settle, press } = await opened();
        http.expectOne(CANDIDATES).flush(null, { status: 500, statusText: 'x' });
        await settle();
        press('إعادة المحاولة');
        await settle();
        expect(save(el).disabled).toBe(true);
        http.expectOne(CANDIDATES).flush(PEOPLE);
        await settle();
        expect(window_(el).querySelector('ams-load-error')).toBeNull();
        expect(chosen(el)).toBe('منى السيد (EMP_0002)');
        expect(save(el).disabled).toBe(false);
        save(el).click();
        await settle();
        const put = http.expectOne((r) => r.method === 'PUT');
        expect([put.request.url, put.request.body]).toEqual(['/api/departments/d1/manager', { managerId: 'e2' }]);
      });

      it("says the server's own sentence for a refusal", async () => {
        const { el, http, settle } = await opened();
        http.expectOne(CANDIDATES).flush({ type: 'x', title: 'Department.SomethingNew', status: 403, detail: 'رفض الخادم.' }, { status: 403, statusText: 'x' });
        await settle();
        expect(window_(el).querySelector('ams-load-error')?.textContent).toContain('رفض الخادم.');
        expect(save(el).disabled).toBe(true);
      });

      it('a manager the people do not list is still the one chosen', async () => {
        const { el, http, settle } = await opened();
        http.expectOne(CANDIDATES).flush(PEOPLE.slice(0, 1));
        await settle();
        expect(chosen(el)).toBe('منى السيد');
      });
    });
  });
});
