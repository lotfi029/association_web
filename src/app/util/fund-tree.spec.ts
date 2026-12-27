import { describe, expect, it } from 'vitest';
import { isPocket, needsProgram, pocketsOf, topFunds } from './fund-tree';

const fund = (id: string, parentFundId: string | null = null, balance = 0) => ({ id, nameAr: id, isActive: true, parentFundId, balance });
const FUNDS = [fund('gen', null, 900), fund('spo'), fund('p1', 'spo', 50), fund('p2', 'spo')];

describe('fund-tree', () => {
  it('a list shows the funds without their pockets', () => {
    expect(topFunds(FUNDS).map((f) => f.id)).toEqual(['gen', 'spo']);
    expect(pocketsOf(FUNDS, 'spo').map((f) => f.id)).toEqual(['p1', 'p2']);
    expect([isPocket(FUNDS, 'p1'), isPocket(FUNDS, 'spo'), isPocket(FUNDS, null)]).toEqual([true, false, false]);
  });

  it('a pocket whose fund the caller does not see stands alone', () => {
    expect(topFunds([fund('gen'), fund('p1', 'spo')]).map((f) => f.id)).toEqual(['gen', 'p1']);
  });

  it('the fund around the programs is not enough, unless it holds money of no program', () => {
    expect([needsProgram(FUNDS, 'spo'), needsProgram(FUNDS, 'p1'), needsProgram(FUNDS, 'gen'), needsProgram(FUNDS, '')]).toEqual([true, false, false, false]);
    expect(needsProgram([fund('spo', null, 10), fund('p1', 'spo')], 'spo')).toBe(false);
  });
});
