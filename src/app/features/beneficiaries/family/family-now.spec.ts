import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import type { NeedDto } from '@data/beneficiaries/models/need.model';
import { familyPlace, familyWaits, lastReceived, needTitle, waitActionLabel, waitingNeeds } from './family-now';

const family = (over: Partial<BeneficiarySummary>) => ({ status: 'Active', waitingBeneficiariesCount: 0, ...over }) as BeneficiarySummary;
const need = (turn: string, kind = 'Issue', waitsFor: 'Stock' | 'Finance' | 'Data' | null = null) => ({ id: 'n', number: 'N', titleAr: 'سرير طبي', kind, turn, waitsFor });
const said = (over: Partial<BeneficiarySummary>) => familyWaits(family(over)).map((w) => [w.text, w.detail, w.mine].join('|'));

describe('what a family waits for', () => {
  it('nothing', () => expect(said({})).toEqual([]));

  it('names the need and where it stands', () => {
    expect(said({ nextNeed: need('Now') })).toEqual(['سرير طبي|متاح الآن|true']);
    expect(said({ nextNeed: need('Now', 'Finance') })).toEqual(['سرير طبي|جاهز للصرف|true']);
    expect(said({ nextNeed: need('Step') })).toEqual(['سرير طبي|ينقصه شيء منك|true']);
    expect(said({ nextNeed: need('Other', 'Issue', 'Stock') })).toEqual(['سرير طبي|بانتظار المخزن|false']);
    expect(said({ nextNeed: need('Other', 'Finance', 'Finance') })).toEqual(['سرير طبي|بانتظار المالية|false']);
    expect(said({ nextNeed: need('Other', 'Issue', 'Data') })).toEqual(['سرير طبي|بانتظار إكمال البيانات|false']);
  });

  it('puts what the user can do before the waiting list, and that before what others do', () => {
    expect(said({ status: 'Waiting', researcherOpinion: 'NeedsCompletion', nextNeed: need('Now') }).map((x) => x.split('|')[0])).toEqual(['سرير طبي', 'البحث الاجتماعي غير مكتمل', 'دورها في قائمة الانتظار']);
    expect(said({ status: 'Waiting', nextNeed: need('Other', 'Issue', 'Stock') }).map((x) => x.split('|')[0])).toEqual(['دورها في قائمة الانتظار', 'سرير طبي']);
    expect(said({ waitingBeneficiariesCount: 1 })).toEqual(['فرد منها في قائمة الانتظار||false']);
  });

  it('a stopped family waits for nothing else', () => {
    expect(said({ status: 'Suspended', statusReason: 'تحديث الأوراق', nextNeed: need('Now') })).toEqual(['موقوفة|تحديث الأوراق|false']);
  });

  it('says where it lives, the nearest name first', () => {
    const at = (villageAr: string | null, centerAr: string | null, governorateAr: string | null) => familyPlace(family({ standardAddress: { villageAr, centerAr, governorateAr } as never, address: null }));
    expect([at('منشأة', 'إبشواي', 'الفيوم'), at(null, null, 'الفيوم'), at(null, null, null)]).toEqual(['منشأة، إبشواي', 'الفيوم', '—']);
  });
});

describe('the «الآن» tab', () => {
  const n = (over: Partial<NeedDto>) => ({ status: 'Draft', priority: 'Normal', createdAtUtc: '2026-12-01T00:00:00Z', statusDate: '2026-12-01', kind: 'Issue', ...over }) as NeedDto;

  it('waits only for the needs still open', () => {
    const rows = waitingNeeds([n({ id: 'a' }), n({ id: 'b', status: 'Completed' }), n({ id: 'c', status: 'Cancelled' })]);
    expect(rows.map((r) => r.id)).toEqual(['a']);
  });

  it('lists what reached the family, the latest first', () => {
    const rows = lastReceived([n({ id: 'a', status: 'Completed', statusDate: '2026-11-20' }), n({ id: 'b' }), n({ id: 'c', status: 'Completed', statusDate: '2026-12-11' })]);
    expect(rows.map((r) => r.id)).toEqual(['c', 'a']);
  });

  it('names a need by its item, or by the purpose of a sum', () => {
    expect(needTitle({ kind: 'Issue', categoryAr: 'أثاث', itemNameAr: 'سرير طبي' })).toBe('سرير طبي');
    expect(needTitle({ kind: 'Finance', categoryAr: 'إيجار', itemNameAr: null })).toBe('إيجار');
  });

  it('says the one button in the design\'s words', () => {
    expect(waitActionLabel('execute', 'Issue')).toBe('تسليم');
    expect(waitActionLabel('execute', 'Finance')).toBe('صرف');
    expect(waitActionLabel('execute', 'Lending')).toBe('إعارة');
    expect(waitActionLabel('buy', 'Issue')).toBe('شراء');
    expect(waitActionLabel('view', 'Issue')).toBeNull();
  });
});
