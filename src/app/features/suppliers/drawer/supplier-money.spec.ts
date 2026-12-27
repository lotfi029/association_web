import { HttpBackend, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { RECORD_WINDOW, type RecordRef } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import { SupplierMoney } from './supplier-money';

const doc = (id: string, patch: object) => ({
  id, number: `EXP_${id}`, type: 'Expense', status: 'Draft', date: '2026-12-20', amount: 30, fundNameAr: 'الصندوق العام', categoryNameAr: 'مشتريات', notes: null, ...patch,
});

describe('SupplierMoney', () => {
  let asked: HttpRequest<unknown>[];
  let opened: RecordRef[];
  let items: unknown[];

  beforeEach(() => {
    asked = [];
    opened = [];
    items = [doc('1', {}), doc('2', { type: 'Income', status: 'Approved', notes: 'تبرع المورد' })];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle: (req: HttpRequest<unknown>) => (asked.push(req), of(new HttpResponse({ body: { items, totalCount: items.length, page: 1, pageSize: 20 } }))) } },
        { provide: RECORD_WINDOW, useValue: { open: (ref: RecordRef) => opened.push(ref) } },
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, employeeId: () => 'E1' } },
      ],
    });
  });

  const open = async () => {
    const fixture = TestBed.createComponent(SupplierMoney);
    fixture.componentRef.setInput('supplierId', 's1');
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    return fixture.nativeElement as HTMLElement;
  };

  it('asks for this supplier only, and a row opens its document', async () => {
    const el = await open();
    expect(asked.map((r) => [r.url, r.params.get('supplierId')])).toEqual([['/api/finance/transactions', 's1']]);
    const rows = [...el.querySelectorAll('tbody tr')].map((r) => r.textContent!.replace(/\s+/g, ' '));
    expect(rows[0]).toContain('مشتريات');
    expect(rows[0]).toContain('مسودة');
    expect(rows[1]).toContain('تبرع المورد');
    expect(rows[1]).toContain('مُرحّل');
    el.querySelector<HTMLButtonElement>('[data-row-id="2"] button')!.click();
    expect(opened).toEqual([{ kind: 'transaction', id: '2' }]);
  });

  it('says so when there is none', async () => {
    items = [];
    expect((await open()).textContent).toContain('لا مستندات مالية');
  });
});
