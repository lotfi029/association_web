import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import type { DepartmentSummary, EmployeeRef } from '../models/department.model';
import { DepartmentsPage } from './departments-page';

const DEPARTMENT: DepartmentSummary = { id: 'd1', code: 'HR', nameAr: 'الموارد البشرية', managerId: 'm2', managerName: 'منى السيد', isActive: true };
const CANDIDATES: readonly EmployeeRef[] = [
  { id: 'm1', name: 'سارة محمود', employeeNumber: '1001' },
  { id: 'm2', name: 'منى السيد', employeeNumber: '1002' },
];
const CANDIDATES_URL = '/api/departments/manager-candidates';
const SERVER_SAYS = 'لا تملك صلاحية قراءة المرشحين.';

/** What the candidates read answers, one answer per read. */
type Answer = (request: TestRequest) => void;
const fails: Answer = (r) => r.flush(null, { status: 500, statusText: 'Server Error' });
const refuses: Answer = (r) => r.flush({ title: 'Test.Refused', status: 403, detail: SERVER_SAYS }, { status: 403, statusText: 'Forbidden' });
const arrives: Answer = (r) => r.flush(CANDIDATES);

async function openWindow(first: Answer) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: PermissionService, useValue: { employeeId: signal('me'), has: () => true } },
    ],
  });
  const fixture = TestBed.createComponent(DepartmentsPage);
  const root = fixture.nativeElement as HTMLElement;
  document.body.append(root);
  const http = TestBed.inject(HttpTestingController);
  const answers = [first];
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const r of http.match((q) => q.method === 'GET')) {
        if (r.cancelled) continue;
        if (r.request.url === '/api/departments') r.flush([DEPARTMENT]);
        else if (r.request.url === CANDIDATES_URL) (answers.shift() ?? arrives)(r);
        else throw new Error(`an unexpected read: ${r.request.url}`);
      }
    }
    fixture.detectChanges();
  };
  const press = async (button: HTMLElement | null | undefined): Promise<void> => {
    if (!button) throw new Error('the button is not on the screen');
    button.click();
    await settle();
  };
  const window = () => root.querySelector<HTMLElement>('[data-testid="department-manager"]');
  const save = () => window()?.querySelector<HTMLButtonElement>('[data-testid="dialog-save"] button, button[data-testid="dialog-save"]');
  const retry = () => window()?.querySelector<HTMLButtonElement>('ams-load-error [data-testid="load-retry"] button, ams-load-error button');
  const puts = () => http.match((q) => q.method === 'PUT');

  await settle();
  await press([...root.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim() === 'تعيين مدير'));
  return { root, window, save, retry, puts, press, settle };
}

/** A failed candidates read must never leave «بدون مدير» as the only choice with save on (found in the review of ticket 259). */
describe('الأقسام: «تعيين مدير» when the candidates fail to load', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    document.body.querySelectorAll('app-departments-page, [ng-version]').forEach((e) => e.remove());
  });

  it('shows the failure with «إعادة المحاولة», keeps save off and sends nothing', async () => {
    const page = await openWindow(fails);

    expect(page.window()?.querySelector('ams-load-error')).not.toBeNull();
    expect(page.retry()?.textContent?.trim()).toBe('إعادة المحاولة');
    expect(page.window()?.querySelector('select')).toBeNull();
    expect(page.window()?.textContent).not.toContain('بدون مدير');
    expect(page.save()?.disabled).toBe(true);

    await page.press(page.save());
    expect(page.puts()).toHaveLength(0);
  });

  it('after a retry that succeeds, the current manager is chosen and save sends them', async () => {
    const page = await openWindow(fails);
    await page.press(page.retry());

    expect(page.window()?.querySelector('ams-load-error')).toBeNull();
    expect(page.window()?.querySelector<HTMLSelectElement>('select')?.value).toBe('m2');
    expect(page.save()?.disabled).toBe(false);

    page.save()?.click();
    await new Promise((r) => setTimeout(r));
    const sent = page.puts();
    expect(sent).toHaveLength(1);
    expect(sent[0].request.url).toBe('/api/departments/d1/manager');
    expect(sent[0].request.body).toEqual({ managerId: 'm2' });
    sent[0].flush(null);
    await page.settle();
    expect(page.window()).toBeNull();
  });

  it('keeps the current manager chosen even when the candidates do not list them', async () => {
    const page = await openWindow((r) => r.flush(CANDIDATES.filter((c) => c.id !== DEPARTMENT.managerId)));

    const select = page.window()?.querySelector<HTMLSelectElement>('select');
    expect(select?.value).toBe('m2');
    expect(select?.selectedOptions[0]?.textContent?.trim()).toBe('منى السيد');
  });

  it("shows the server's own Arabic sentence for a refusal", async () => {
    const page = await openWindow(refuses);

    expect(page.window()?.querySelector('ams-load-error')?.textContent).toContain(SERVER_SAYS);
    expect(page.save()?.disabled).toBe(true);
  });
});
