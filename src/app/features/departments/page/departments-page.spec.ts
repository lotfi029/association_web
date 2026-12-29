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
});
