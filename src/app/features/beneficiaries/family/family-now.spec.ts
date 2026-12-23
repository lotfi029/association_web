import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import { familyPlace, familyWaits } from './family-now';

const family = (over: Partial<BeneficiarySummary>) => ({ status: 'Active', waitingBeneficiariesCount: 0, ...over }) as BeneficiarySummary;
const need = (turn: string, kind = 'Issue', waitsFor: 'Stock' | 'Finance' | 'Data' | null = null) => ({ id: 'n', number: 'N', titleAr: 'سرير طبي', kind, turn, waitsFor });
const said = (over: Partial<BeneficiarySummary>) => familyWaits(family(over)).map((w) => [w.text, w.detail, w.mine].join('|'));

describe('what a family waits for', () => {
  it('nothing', () => expect(said({})).toEqual([]));

  it('names the need and where it stands', () => {
    expect(said({ nextNeed: need('Now') })).toEqual(['سرير طبي|جاهز للتسليم|true']);
    expect(said({ nextNeed: need('Now', 'Finance') })).toEqual(['سرير طبي|جاهز للصرف|true']);
    expect(said({ nextNeed: need('Step') })).toEqual(['سرير طبي|ينقصه شيء منك|true']);
    expect(said({ nextNeed: need('Other', 'Issue', 'Stock') })).toEqual(['سرير طبي|عند المخزن|false']);
    expect(said({ nextNeed: need('Other', 'Finance', 'Finance') })).toEqual(['سرير طبي|عند المالية|false']);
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
