import { Router } from '@angular/router';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import type { MoneyLine } from '@data/beneficiaries/models/case-data.model';
import type { NeedPressDocument, NeedPressPlan } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { NeedPressFinish } from '../needs/need-press-finish';
import { ExpenseToNeeds } from './expense-to-needs';

const LINE: MoneyLine = { id: 'l1', beneficiaryId: null, beneficiaryNameAr: null, typeId: 't1', typeAr: 'علاج', amount: 100, note: null, isRestricted: false };
const DRAFT: NeedPressDocument = { docType: 'StockIssue', id: 'd1', number: 'ISS-1', status: 'Draft', needIds: ['n1'] };
const plan = (requiredFile: NeedPressPlan['requiredFile']): NeedPressPlan => ({
  docType: 'StockIssue',
  finishes: !requiredFile,
  requiredFile,
  warehouseId: 'w1',
  lines: [{ needId: 'n1', qty: 1, before: 5, after: 4 }],
});

/** The window's own members, as the template reaches them. */
interface Inside {
  rows: { update(fn: (rows: readonly unknown[]) => readonly unknown[]): void };
  stage(): string;
  asks(): readonly NeedPressPlan[];
  made(): readonly { doc: NeedPressDocument; problem: string | null }[];
  save(execute: boolean): Promise<void>;
  setFile(p: NeedPressPlan, file: File | null): void;
  pressSaved(): Promise<void>;
  close(): void;
}

/** association_docs #36: «حفظ وتنفيذ» asks for the file a stock document waits for, then finishes the document with it. */
describe('ExpenseToNeeds: the required file', () => {
  let fixture: ComponentFixture<ExpenseToNeeds>;
  let inside: Inside;
  const api = { defaults: vi.fn(), stock: vi.fn(), convertExpenses: vi.fn(), preview: vi.fn(), press: vi.fn() };
  const finisher = { finish: vi.fn() };

  async function open(requiredFile: NeedPressPlan['requiredFile']): Promise<void> {
    api.preview.mockReturnValue(of({ planned: [plan(requiredFile)], refused: [] }));
    fixture = TestBed.createComponent(ExpenseToNeeds);
    fixture.componentRef.setInput('familyId', 'f1');
    fixture.componentRef.setInput('lines', [LINE]);
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    await fixture.whenStable();
    inside = fixture.componentInstance as unknown as Inside;
    // The expense is turned into a stock need, as «تغيير» does.
    inside.rows.update((rows) => rows.map((r) => ({ ...(r as object), own: { type: 'Inventory', itemId: 'it1', quantity: 1, categoryId: 'c1' } })));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    api.defaults.mockReturnValue(of({ accountId: null, warehouseId: 'w1', expenseCategoryId: null }));
    api.stock.mockReturnValue(of([{ itemId: 'it1', warehouses: [{ warehouseId: 'w1', freeQty: 5, freeUnits: 0 }] }]));
    api.convertExpenses.mockReturnValue(of([{ id: 'n1', number: 'NED-1' }]));
    api.press.mockReturnValue(of({ made: [DRAFT], refused: [] }));
    finisher.finish.mockImplementation(async (doc: NeedPressDocument, file: File | null) => ({ doc: file ? { ...doc, status: 'Submitted' } : doc, problem: null }));
    TestBed.configureTestingModule({
      providers: [
        { provide: NeedsApiService, useValue: api },
        { provide: FinanceLookupsApiService, useValue: { accounts: () => of([]), categories: () => of([]) } },
        { provide: ReferenceStore, useValue: { items: () => new Map([['it1', { nameAr: 'سرير طبي', isLendable: false, unitNameAr: 'قطعة' }]]) } },
        { provide: PermissionService, useValue: { has: () => true } },
        { provide: ErrorDisplayService, useValue: { messageFor: () => 'خطأ' } },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: NeedPressFinish, useValue: finisher },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('asks for the file after the save, and finishes the document with it', async () => {
    await open('DistributionProof');
    await inside.save(true);
    fixture.detectChanges();

    expect(api.convertExpenses).toHaveBeenCalledTimes(1);
    expect(api.press).not.toHaveBeenCalled();
    expect(inside.stage()).toBe('files');
    expect(inside.asks()).toHaveLength(1);
    expect(document.querySelector('[data-testid="convert-file"]')).not.toBeNull();

    const file = new File(['x'], 'proof.pdf', { type: 'application/pdf' });
    inside.setFile(inside.asks()[0], file);
    await inside.pressSaved();

    expect(api.press).toHaveBeenCalledWith('issue', ['n1']);
    expect(finisher.finish).toHaveBeenCalledWith(DRAFT, file);
    expect(inside.stage()).toBe('result');
    expect(inside.made()[0].doc.status).toBe('Submitted');
  });

  it('leaves the Draft waiting when no file is chosen', async () => {
    await open('DistributionProof');
    await inside.save(true);
    await inside.pressSaved();

    expect(finisher.finish).toHaveBeenCalledWith(DRAFT, null);
    expect(inside.made()[0].doc.status).toBe('Draft');
  });

  it('executes at once when no document asks for a file', async () => {
    await open(null);
    await inside.save(true);

    expect(api.press).toHaveBeenCalledWith('issue', ['n1']);
    expect(inside.stage()).toBe('result');
  });

  it('keeps the saved needs when the file step is left', async () => {
    await open('Pledge');
    let converted = 0;
    fixture.componentInstance.converted.subscribe(() => converted++);
    await inside.save(true);
    inside.close();

    expect(api.press).not.toHaveBeenCalled();
    expect(converted).toBe(1);
    expect(fixture.componentInstance.open()).toBe(false);
  });
});
