import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import type { NeedDto } from '@data/beneficiaries/models/need.model';
import type { FamilyNextNeed } from '@data/reference/models/master-data.model';
import { familyWaits } from '../family/family-now';
import { FamilyWaits } from './family-waits';

const need = (over: Partial<NeedDto>) =>
  ({
    id: 'n',
    number: 'NED-1',
    kind: 'Issue',
    categoryAr: 'أثاث',
    itemNameAr: 'سرير طبي',
    quantity: 1,
    unitNameAr: 'قطعة',
    amount: null,
    priority: 'Normal',
    status: 'Draft',
    statusAr: 'مسودة',
    statusDate: '2026-12-01',
    createdAtUtc: '2026-12-01T00:00:00Z',
    tags: [],
    missing: [],
    turn: 'Now',
    waitsFor: null,
    ...over,
  }) as NeedDto;

/** The family as the list reads it, waiting for this need. */
const waitingFor = (n: NeedDto) =>
  ({
    id: 'f',
    status: 'Active',
    waitingBeneficiariesCount: 0,
    nextNeed: { id: n.id, number: n.number, titleAr: 'سرير طبي', kind: n.kind, turn: n.turn, waitsFor: n.waitsFor, tags: n.tags as FamilyNextNeed['tags'], missing: n.missing } satisfies FamilyNextNeed,
  }) as BeneficiarySummary;

const inList = (n: NeedDto) => familyWaits(waitingFor(n))[0]?.detail;

/** The words on the need's row in «الآن», after its quantity or amount. */
function inFile(n: NeedDto): string | undefined {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: PermissionService, useValue: { has: () => true } }] });
  const fixture = TestBed.createComponent(FamilyWaits);
  fixture.componentRef.setInput('family', waitingFor(n));
  fixture.componentRef.setInput('needs', [n]);
  fixture.detectChanges();
  const row = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="family-wait-NED-1"] .wait__text > span');
  return row?.textContent?.split('، ').slice(1).join('، ').trim();
}

describe('one need, in «الأسر» and in «الآن» of the file', () => {
  it('ready to hand over', () => {
    const n = need({ turn: 'Now' });
    expect([inList(n), inFile(n)]).toEqual(['متاح الآن', 'متاح الآن']);
  });

  it('a sum ready to pay', () => {
    const n = need({ turn: 'Now', kind: 'Finance', amount: 500 });
    expect([inList(n), inFile(n)]).toEqual(['جاهز للصرف', 'جاهز للصرف']);
  });

  it.each([
    ['Stock', 'بانتظار المخزن'],
    ['Finance', 'بانتظار المالية'],
    ['Data', 'بانتظار إكمال البيانات'],
  ] as const)('waiting for someone else (%s)', (waitsFor, words) => {
    const n = need({ turn: 'Other', waitsFor });
    expect([inList(n), inFile(n)]).toEqual([words, words]);
  });

  it('the reader\'s own step, while its purchase order is open', () => {
    const n = need({ turn: 'Step', tags: ['Unavailable', 'Buying'] });
    expect([inList(n), inFile(n)]).toEqual(['قيد الشراء', 'قيد الشراء']);
  });

  it.each([
    ['fields are missing', ['Incomplete'], ['اسم المستلم', 'بند المصروف'], 'ينقصه: اسم المستلم، بند المصروف'],
    ['its document waits', ['AwaitingCompletion'], [], 'المستند ينتظر الإكمال'],
    ['nothing in stock', ['Unavailable'], [], 'غير متاح'],
    ['nothing in stock and no warehouse named', ['Incomplete', 'Unavailable'], ['المخزن'], 'غير متاح'],
  ] as const)('the reader\'s own step: %s', (_, tags, missing, words) => {
    const n = need({ turn: 'Step', tags, missing });
    expect([inList(n), inFile(n)]).toEqual([words, words]);
  });

  it.each([
    ['absent', {}],
    ['null', { tags: null, missing: null }],
  ])('the reader\'s own step, from an API that does not say why (%s)', (_, why) => {
    const nextNeed: FamilyNextNeed = { id: 'n', number: 'NED-1', titleAr: 'سرير طبي', kind: 'Issue', turn: 'Step', waitsFor: null, ...why };
    expect(familyWaits({ ...waitingFor(need({})), nextNeed })[0]?.detail).toBe('ينقصه شيء منك');
  });
});
