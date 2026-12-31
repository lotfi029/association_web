import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { FinanceNamesStore } from '@data/reference/finance-names.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { NeedEditor } from './need-editor';
import { NeedPage } from './need-page';
import { NeedWindow } from './need-window';

@Component({ selector: 'app-need-editor', template: '{{ edited() }}' })
class EditorStub {
  protected readonly edited = signal('');
  edit(n: { id: string }): void {
    this.edited.set(`edits ${n.id}`);
  }
}

const VIEW = 'Inventory.Beneficiaries.View';
const UPDATE = 'Inventory.Beneficiaries.Update';
const EXPORT = 'Inventory.Beneficiaries.Export';
const DELETE = 'Inventory.Beneficiaries.Needs.Delete';
const ISSUE = 'Inventory.StockEntries.Create';
const BUY = 'Inventory.PurchaseOrders.Manage';
const need = (over: Record<string, unknown> = {}) => ({
  id: 'n1', number: 'NED-2026-000001', familyId: 'fam', familyNameAr: 'أسرة', beneficiaryNameAr: null, kind: 'Issue', kindAr: 'صرف', status: 'Draft', statusAr: 'مسودة',
  statusDate: '2026-12-24', statusReason: null, priority: 'Normal', priorityAr: 'عادية', tags: ['Unavailable'], missing: ['الصنف'], turn: 'Other', categoryAr: 'أجهزة', categoryPathAr: 'أجهزة',
  amount: null, accountId: null, expenseCategoryId: null, itemNameAr: null, quantity: null, unitNameAr: null, warehouseId: null, neededBy: null, description: null, notes: null,
  createdAtUtc: '2026-12-24T08:00:00Z', sourceExpenseLine: null, completedByDocType: null, completedByDocId: null, completedByDocNumber: null, ...over,
});

/** association_docs#232: the main button stands in the title's row, so the need's other actions are in «المزيد», as on a kitchen line's page. */
describe('NeedPage: its row of buttons', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function opened(held: readonly string[], over: Record<string, unknown> = {}, shown: Type<unknown> = NeedPage) {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const names = signal(new Map());
    const params = convertToParamMap({ id: 'n1' });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { paramMap: of(params), snapshot: { paramMap: params } } },
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
        { provide: ReferenceStore, useValue: { warehouses: names } },
        { provide: FinanceNamesStore, useValue: { accounts: names, categories: names } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
    TestBed.overrideComponent(NeedPage, { remove: { imports: [NeedEditor] }, add: { imports: [EditorStub] } });
    const fixture = TestBed.createComponent(shown);
    if (shown === NeedWindow) fixture.componentRef.setInput('needId', 'n1');
    const settle = async (): Promise<void> => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    await settle();
    TestBed.inject(HttpTestingController).expectOne('/api/needs/n1').flush({ need: need(over), documents: [], madeDocuments: [], stock: null });
    await settle();
    const page: HTMLElement = fixture.nativeElement;
    const top = page.querySelector<HTMLElement>('.ams-top__actions')!;
    const text = (e: Element): string => e.textContent!.trim();
    return {
      page,
      top,
      /** What stands in the title's row, without what the closed menu holds. */
      row: () => [...top.querySelectorAll('button')].filter((b) => !b.closest('[hidden]')).map(text),
      menu: () => [...top.querySelectorAll('.ams-menu-button__pop button')].map(text),
      choose: async (label: string): Promise<void> => {
        top.querySelector<HTMLButtonElement>('[data-testid="need-more"]')!.click();
        await settle();
        [...top.querySelectorAll<HTMLButtonElement>('.ams-menu-button__pop button')].find((b) => text(b) === label)!.click();
        await settle();
      },
    };
  }

  it('with all five actions the row has «تنفيذ» and «المزيد», which holds the other four and the file', async () => {
    const { top, row, menu } = await opened([VIEW, UPDATE, DELETE, ISSUE, BUY]);
    expect(row()).toEqual(['تنفيذ', 'المزيد']);
    expect(menu()).toEqual(['شراء', 'تعديل', 'إلغاء الاحتياج', 'حذف', 'بي دي إف']);
    expect(top.querySelector<HTMLButtonElement>('[data-testid="need-execute"] button')!.disabled).toBe(true);
    expect(top.querySelector('[data-testid="need-execute-why"]')!.textContent).toBe('بيانات ناقصة: الصنف');
  });

  it.each([
    ['تعديل', 'app-need-editor', 'edits n1'],
    ['إلغاء الاحتياج', 'ams-reason-dialog', 'سبب الإلغاء'],
    ['حذف', 'ams-confirm-dialog', 'حذف الاحتياج NED-2026-000001 نهائيًا'],
  ])('«%s» in «المزيد» opens what its button opened', async (label, where, says) => {
    const { page, choose } = await opened([VIEW, UPDATE, DELETE, ISSUE, BUY]);
    expect(page.querySelector(where)!.textContent).not.toContain(says);
    await choose(label);
    expect(page.querySelector(where)!.textContent).toContain(says);
  });

  it.each([
    ['who only reads exports it', [VIEW], {}, ['المزيد'], ['بي دي إف']],
    ['who may export has the sheet too', [VIEW, EXPORT], {}, ['المزيد'], ['بي دي إف', 'إكسل']],
    ['who may not delete has no «حذف»', [VIEW, UPDATE], {}, ['المزيد'], ['تعديل', 'إلغاء الاحتياج', 'بي دي إف']],
    ['a cancelled need edits its notes only', [VIEW, UPDATE, DELETE, ISSUE, BUY], { status: 'Cancelled' }, ['المزيد'], ['تعديل الملاحظات', 'حذف', 'بي دي إف']],
    ['a completed one is reversed', [VIEW, 'Inventory.StockEntries.Cancel'], { status: 'Completed' }, ['المزيد'], ['عكس', 'بي دي إف']],
  ])('%s', async (_, held, over, inRow, inMenu) => {
    const { row, menu } = await opened(held, over);
    expect([row(), menu()]).toEqual([inRow, inMenu]);
  });

  it('its file is asked for by its id', async () => {
    const { choose } = await opened([VIEW]);
    await choose('بي دي إف');
    const asked = TestBed.inject(HttpTestingController).expectOne('/api/needs/export');
    expect([asked.request.method, asked.request.body]).toEqual(['POST', { ids: ['n1'], format: 'pdf' }]);
  });

  it('the side window keeps every action as a button in its footer', async () => {
    const { page } = await opened([VIEW, UPDATE, DELETE, ISSUE, BUY], {}, NeedWindow);
    const foot = page.ownerDocument.querySelector('.need-foot')!;
    expect([...foot.querySelectorAll('button')].filter((b) => !b.closest('[hidden]')).map((b) => b.textContent!.trim())).toEqual(['تنفيذ', 'شراء', 'تعديل', 'إلغاء الاحتياج', 'تصدير', 'حذف', 'إغلاق']);
    expect([...foot.querySelectorAll('ams-button[data-testid]')].map((b) => b.getAttribute('data-testid'))).toEqual(['need-execute', 'need-buy', 'need-edit', 'need-cancel', 'need-delete', 'need-close']);
  });
});
