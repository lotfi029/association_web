import { HttpBackend, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { FamilyDistributionsTab } from './distributions-tab';

describe('FamilyDistributionsTab', () => {
  /** association_docs#102: «المطبخ» of «التقارير» also opens for who may read its summary alone, and this link is to another report. */
  it('links to the meal report only for who may run it', () => {
    const link = (...held: string[]) => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          provideHttpClient(),
          { provide: HttpBackend, useValue: { handle: () => of(new HttpResponse({ body: [] })) } },
          { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)), employeeId: () => null } },
        ],
      });
      const fixture = TestBed.createComponent(FamilyDistributionsTab);
      fixture.componentRef.setInput('familyId', 'f1');
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('[data-testid="ben-meals-link"]') !== null;
    };
    expect(link('Kitchen.Reports.View')).toBe(true);
    expect(link('Kitchen.Dashboard.View', 'Kitchen.Production.View')).toBe(false);
  });

  it('ticket 249: an issue whose value the API holds back says «—», never 0; its quantity stays', async () => {
    const issue = { id: 'd1', number: 'SI-2026-0001', status: 'Submitted', postingDate: '2026-12-20', isReturn: false, warehouseId: null, beneficiaryId: null, lineCount: 1, qty: -4, hasProof: false, notes: null, createdByEmployeeId: null, submittedAtUtc: null };
    const rows = [{ ...issue, value: null }, { ...issue, id: 'd2', value: -20 }];
    const body = (url: string) => (url.endsWith('/families/f1/issues') ? rows : url.endsWith('/warehouses/mine') ? { hasAll: false, canOperateAll: false, warehouses: [] } : []);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle: (req: { url: string }) => of(new HttpResponse({ body: body(req.url) })) } },
        { provide: PermissionService, useValue: { has: (p: string) => p === 'Inventory.StockEntries.View', hasAny: () => false, employeeId: () => null } },
      ],
    });
    const fixture = TestBed.createComponent(FamilyDistributionsTab);
    fixture.componentRef.setInput('familyId', 'f1');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const said = [...(fixture.nativeElement as HTMLElement).querySelectorAll('[data-testid="ben-issue-rows"] .meta')].map((m) => m.textContent!.replace(/\s+/g, ' ').trim());
    expect(said.map((s) => s.slice(s.indexOf('الكمية')))).toEqual(['الكمية 4 · القيمة —', 'الكمية 4 · القيمة 20.00 ج.م.']);
  });
});