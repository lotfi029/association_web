import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsFundOffer, type FundOfferAnswer, type FundOfferShort } from './fund-offer';

const money = (v: number): string => `${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(v)} ج.م.`;
const SHORT: FundOfferShort = {
  fundName: 'المطبخ', has: 300, needed: 1000, missing: 700, after: -700, canTakeRest: true, canGoBelowZero: false, reason: null,
  generalName: 'صندوق الخير العام', generalHas: 5000, generalAfter: 4300, generalBelowZero: false,
};

function box(over: Partial<FundOfferShort> = {}) {
  const fixture = TestBed.createComponent(AmsFundOffer);
  fixture.componentRef.setInput('short', { ...SHORT, ...over });
  fixture.componentRef.setInput('money', money);
  const answers: (FundOfferAnswer | 'declined')[] = [];
  fixture.componentInstance.accepted.subscribe((a) => answers.push(a));
  fixture.componentInstance.declined.subscribe(() => answers.push('declined'));
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  return {
    answers,
    text: () => root.textContent!.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' '),
    has: (id: string) => root.querySelector(`[data-testid="${id}"]`) !== null,
    press: (id: string) => {
      root.querySelector<HTMLElement>(`[data-testid="${id}"] button`)!.click();
      fixture.detectChanges();
    },
  };
}

/** association_docs#157: every answer to a short fund. */
describe('AmsFundOffer', () => {
  it('offers the rest with both figures, and sends the figure that was shown', () => {
    const b = box();
    expect(b.text()).toContain('لا يكفي رصيد صندوق المطبخ');
    expect(b.text()).toContain('أخذ 700.00 ج.م من صندوق الخير العام؟');
    expect(b.text()).toContain('ويبقى فيه 4,300.00 ج.م بعدها');
    expect(b.has('fund-offer-ask-below')).toBe(false);
    b.press('fund-offer-take');
    expect(b.answers).toEqual([{ missing: 700, fromGeneral: true, generalBelowZero: false }]);
  });

  it('says that the general fund itself would go below zero, and sends that it was said', () => {
    const b = box({ generalBelowZero: true, generalHas: 100, generalAfter: -600 });
    expect(b.has('fund-offer-general-below')).toBe(true);
    b.press('fund-offer-take');
    expect(b.answers).toEqual([{ missing: 700, fromGeneral: true, generalBelowZero: true }]);
  });

  it('below zero takes a second press; «رجوع» goes back to the offer', () => {
    const b = box({ canGoBelowZero: true });
    b.press('fund-offer-ask-below');
    expect(b.answers).toEqual([]);
    expect(b.text()).toContain('ويُسجَّل اسمك على المستند');
    b.press('fund-offer-decline');
    expect(b.has('fund-offer-take')).toBe(true);
    b.press('fund-offer-ask-below');
    b.press('fund-offer-below');
    expect(b.answers).toEqual([{ missing: 700, fromGeneral: false, generalBelowZero: false }]);
  });

  it('a reversal asks about below zero at once', () => {
    const b = box({ canTakeRest: false, canGoBelowZero: true, reason: 'NotPayment', generalHas: null, generalAfter: null });
    expect(b.has('fund-offer-below')).toBe(true);
    b.press('fund-offer-decline');
    expect(b.answers).toEqual(['declined']);
  });

  it('no offer: why, and who can finish it; no figure and no button to post', () => {
    const none = { canTakeRest: false, generalHas: null, generalAfter: null } as const;
    const hidden = box({ ...none, reason: 'NoAccess', has: null, needed: null, missing: null, after: null });
    expect(hidden.text()).toContain('يكمله من يستخدم الصندوقين');
    expect(hidden.text()).not.toMatch(/\d/);
    expect(hidden.has('fund-offer-take') || hidden.has('fund-offer-below') || hidden.has('fund-offer-ask-below')).toBe(false);
    expect(box({ ...none, reason: 'GeneralShort', generalHas: 50 }).text()).toContain('في صندوق الخير العام 50.00 ج.م فقط');
    expect(box({ ...none, reason: 'IsGeneral', fundName: 'صندوق الخير العام' }).text()).toContain('لا يؤخذ الباقي');
    expect(box({ ...none, reason: 'NotPayment' }).text()).toContain('فيه 300.00 ج.م فقط، ولا يخرج منه أكثر من رصيده');
  });
});
