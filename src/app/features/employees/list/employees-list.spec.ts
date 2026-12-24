import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input, output } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { EmployeeCreateForm } from '../create/employee-create-form';
import { EmployeesListPage } from './employees-list';

@Component({ selector: 'app-employee-create-form', template: 'النموذج' })
class FormStub {
  readonly embedded = input(false);
  readonly compact = input(false);
  readonly created = output<void>();
  readonly cancelled = output<void>();
  readonly submitting = (): boolean => false;
}

describe('EmployeesListPage: `?new=1`', () => {
  async function open(...held: string[]): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'employees', component: EmployeesListPage }]),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p) } },
      ],
    });
    TestBed.overrideComponent(EmployeesListPage, { remove: { imports: [EmployeeCreateForm] }, add: { imports: [FormStub] } });
    const harness = await RouterTestingHarness.create('/employees?new=1');
    harness.detectChanges();
    await new Promise((r) => setTimeout(r));
    harness.detectChanges();
    return harness.routeNativeElement!.parentElement!;
  }

  it('opens «إضافة موظف» once and leaves the address', async () => {
    const el = await open('HR.Employees.View', 'HR.Employees.Create');
    expect(el.querySelector('[role="dialog"]')?.textContent).toContain('إضافة موظف');
    expect(el.querySelector('app-employee-create-form')).not.toBeNull();
    expect(TestBed.inject(Router).url).toBe('/employees');
  });

  it('opens nothing without the permission of the button', async () => {
    const el = await open('HR.Employees.View');
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/employees');
  });
});
