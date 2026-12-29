import { InventoryPermissions } from '@core/permissions/permissions';
import type { LendableUnitDetail, LendableUnitSummary, RetirementDetail, RetirementLineDetail, RetirementSummary, UnitEventItem, UnitHolder } from '@data/inventory/models/lending.model';
import { day, id } from './lending.fixture';

export const DEVICES = '/api/inventory/lendable-units';
export const REQUESTS = '/api/inventory/retirement-requests';
export const { Request: Retire } = InventoryPermissions.Retirement;

/** A device in the main warehouse, free to lend. */
export const unit = (n: number, over: Partial<LendableUnitSummary> = {}): LendableUnitSummary => ({
  id: id(n), unitNumber: `AST_00000${n}`, productId: 'p1', productNameAr: 'كرسي متحرك', sourceDocumentId: null, supplierId: null, warehouseId: 'w1', serialNumber: `SN-${n}`,
  status: 'Available', statusAr: 'متاح', condition: 'Good', conditionAr: 'جيد', acquiredOn: day(-400), timesLent: 2, unitValue: null, holder: null, ...over,
});

export const holder = (over: Partial<UnitHolder> = {}): UnitHolder => ({
  lendingId: id(70), lendingNumber: 'LND_000070', familyId: 'f1', beneficiaryId: null, lentOn: day(-20), periodType: 'Fixed', expectedReturnDate: day(10),
  familyNumber: 'BEN_001', familyNameAr: 'أسرة 1', memberNameAr: null, ...over,
});

/** The same device, with a family. */
export const lent = (n: number, over: Partial<UnitHolder> = {}): LendableUnitSummary => unit(n, { status: 'OnLoan', statusAr: 'معار', warehouseId: null, holder: holder(over) });

export const unitDetail = (of: LendableUnitSummary, over: Partial<LendableUnitDetail> = {}): LendableUnitDetail => ({
  unit: of, sourceDocumentId: null, sourceDocumentNumber: null, notes: null, retirementRequestId: null, retirementNumber: null, canBeFound: false, ...over,
});

export const event = (n: number, eventType: string, eventTypeAr: string, over: Partial<UnitEventItem> = {}): UnitEventItem => ({
  id: `e${n}`, occurredAtUtc: `2026-05-0${n}T08:00:00Z`, eventType, eventTypeAr, statusBefore: null, statusAfter: 'Available', conditionBefore: null, conditionAfter: 'Good', warehouseIdBefore: null,
  warehouseId: 'w1', familyId: null, beneficiaryId: null, documentType: null, documentId: null, documentNumber: null, note: null, byEmployeeId: 'e1', familyNameAr: null, ...over,
});

/** A request for one damaged wheelchair, waiting. */
export const request = (n: number, over: Partial<RetirementSummary> = {}): RetirementSummary => ({
  id: id(n), number: `RTR_00000${n}`, warehouseId: 'w1', reason: 'Damaged', reasonAr: 'تالف', disposalMethod: null, disposalMethodAr: null, status: 'Pending', statusAr: 'بانتظار التكهين',
  requestedByEmployeeId: 'e1', requestedAtUtc: '2026-05-03T08:00:00Z', decidedByEmployeeId: null, decidedAtUtc: null, lines: 1, totalValue: null, sourceReturnId: null, canDecide: true,
  hasLostLines: false, isMine: true, details: 'انكسر الإطار', items: [{ nameAr: 'كرسي متحرك', quantity: 1 }], ...over,
});

export const requestLine = (n: number, over: Partial<RetirementLineDetail> = {}): RetirementLineDetail => ({
  id: `l${n}`, unitId: id(n), unitNumber: `AST_00000${n}`, productId: 'p1', productNameAr: 'كرسي متحرك', quantity: 1, previousUnitStatus: 'Available', unitValueSnapshot: null, isLost: false,
  serialNumber: null, unitStatus: 'PendingRetirement', unitStatusAr: 'بانتظار التكهين', condition: 'Poor', conditionAr: 'ضعيف', ...over,
});

export const requestDetail = (of: RetirementSummary, over: Partial<RetirementDetail> = {}): RetirementDetail => ({
  request: of, details: of.details, decisionNote: null, lines: [requestLine(5)], sourceLendingId: null, sourceLendingNumber: null, attachments: [], ...over,
});
