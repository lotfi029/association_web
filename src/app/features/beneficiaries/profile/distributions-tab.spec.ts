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
});