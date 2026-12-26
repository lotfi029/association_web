import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsFundNote, fundNoteText, type FundNoteFund } from './fund-note';

const money = (v: number): string => `${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(v)} ج.م.`;
/** The text without the marks that keep a name apart from the figure after it. */
const plain = (text: string): string => text.replace(/[\u2066-\u2069]/g, '');
const fund = (over: Partial<FundNoteFund> = {}): FundNoteFund => ({ fundNameAr: 'الزكاة', balance: 1200, waiting: 300, missing: 0, enough: true, ...over });
const said = (over: Partial<FundNoteFund> = {}): string => plain(fundNoteText(fund(over), money));

/** association_docs#138: what a module's window says about its fund before the money is sent. */
describe('fundNoteText', () => {
  it('with figures, enough: what the fund has and what waits', () => {
    expect(said()).toBe('في صندوق الزكاة 1,200.00 ج.م، ينتظر الترحيل منها 300.00 ج.م.');
  });

  it('with figures, short: the same line and what is missing', () => {
    expect(said({ missing: 450, enough: false })).toBe('في صندوق الزكاة 1,200.00 ج.م، ينتظر الترحيل منها 300.00 ج.م. ينقصه 450.00 ج.م.');
  });

  it('without figures: enough or not, and no digit', () => {
    const none = { balance: null, waiting: null, missing: null };
    expect(said(none)).toBe('رصيد صندوق الزكاة يكفي.');
    expect(said({ ...none, enough: false })).toBe('رصيد صندوق الزكاة لا يكفي الآن.');
  });

  it('one figure held back holds them all back', () => {
    for (const key of ['balance', 'waiting', 'missing'] as const) expect(said({ [key]: null, enough: false })).not.toMatch(/\d/);
  });

  it('a name that starts with «صندوق» is not given the word twice', () => {
    expect(said({ fundNameAr: 'صندوق الخير العام', balance: null })).toBe('رصيد صندوق الخير العام يكفي.');
  });
});

describe('AmsFundNote', () => {
  const render = (over: Partial<FundNoteFund>): HTMLElement => {
    const fixture = TestBed.createComponent(AmsFundNote);
    fixture.componentRef.setInput('fund', fund(over));
    fixture.componentRef.setInput('money', money);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('is a warning only when the fund is short', () => {
    expect(render({}).querySelector('.ams-fund-note--short')).toBeNull();
    const short = render({ enough: false, missing: 450 }).querySelector('.ams-fund-note--short')!;
    expect(plain(short.textContent!.trim())).toContain('ينقصه 450.00 ج.م.');
  });
});
