import { describe, expect, it } from 'vitest';
import type { LoanReadiness } from '@data/finance/models/loan.model';
import { LoanSetupPermissions, loanSetupHints } from './loan-setup-hints';

const money = (n: number) => `${n.toFixed(2)} ج.م.`;
const ALL: LoanSetupPermissions = { accountsView: true, accountsManage: true, transactionsCreate: true, loansSetup: true };
const NONE: LoanSetupPermissions = { accountsView: false, accountsManage: false, transactionsCreate: false, loansSetup: false };
const READY: LoanReadiness = {
  loanFundId: 'f',
  inScope: true,
  activeAccounts: 1,
  availableBalance: 50000,
  largestAccountAvailable: 50000,
  activeProducts: 1,
  centersWithActiveVillage: 1,
  activeProjects: 1,
};
const run = (r: Partial<LoanReadiness> = {}, min: number | null = 12000, can = ALL, state: 'ok' | 'loading' | 'error' | 'fundInactive' | 'noAccess' = 'ok') =>
  loanSetupHints(state, { ...READY, ...r }, min, can, money);

describe('loanSetupHints (LOAN-DELIVERY LD-4)', () => {
  it('all five lines ✅ → complete, nothing to show', () => {
    const h = run();
    expect(h.lines.map((l) => [l.key, l.ok])).toEqual([
      ['account', true],
      ['balance', true],
      ['product', true],
      ['place', true],
      ['project', true],
    ]);
    expect(h.complete).toBe(true);
    expect(h.show).toBe(false);
    expect(h.lines.every((l) => l.link === null)).toBe(true);
  });

  it('① no account → ⚠️, the accounts link with Accounts.View + Accounts.Manage', () => {
    const h = run({ activeAccounts: 0 });
    expect(h.byKey.account.ok).toBe(false);
    expect(h.byKey.account.text).toBe('أضف خزينة واختر الصندوق: صندوق القرض الحسن');
    expect(h.byKey.account.link).toEqual({ label: 'الخزائن والحسابات', path: '/finance/accounts', query: { tab: 'accounts' } });
    expect(h.byKey.account.link?.query).not.toHaveProperty('new');
    expect(h.show).toBe(true);
  });

  it('① without Accounts.Manage (or without Accounts.View) → ask the manager, no link', () => {
    for (const can of [{ ...ALL, accountsManage: false }, { ...ALL, accountsView: false }]) {
      const line = run({ activeAccounts: 0 }, 12000, can).byKey.account;
      expect(line.text).toBe('اطلب من المدير المالي إضافة خزينة');
      expect(line.link).toBeNull();
    }
  });

  it('② no available balance → ⚠️ with the income link (Transactions.Create)', () => {
    const line = run({ availableBalance: 0, largestAccountAvailable: 0 }).byKey.balance;
    expect(line.ok).toBe(false);
    expect(line.link?.path).toBe('/finance/transactions');
    expect(line.link?.query).toEqual({ tab: 'register', new: '1', kind: 'Income' });
  });

  it('② without Transactions.Create → ask the manager, no link', () => {
    const line = run({ availableBalance: 0, largestAccountAvailable: 0 }, 12000, { ...ALL, transactionsCreate: false }).byKey.balance;
    expect(line.text).toBe('اطلب من المدير المالي تسجيل تبرع لصندوق القرض الحسن');
    expect(line.link).toBeNull();
  });

  it('② C-3: money spread across accounts, the largest below the smallest type → ⚠️ with both figures', () => {
    const line = run({ availableBalance: 50000, largestAccountAvailable: 25000 }, 30000).byKey.balance;
    expect(line.ok).toBe(false);
    expect(line.text).toBe('أكبر رصيد في حساب واحد 25000.00 ج.م. — أقل تمويل 30000.00 ج.م.. الصرف يتم من حساب واحد');
  });

  it('② C-3: the largest equal to the smallest type → ✅', () => {
    expect(run({ availableBalance: 30000, largestAccountAvailable: 30000 }, 30000).byKey.balance.ok).toBe(true);
  });

  it('② C-3: no active type → judged on availableBalance > 0 only', () => {
    expect(run({ availableBalance: 1, largestAccountAvailable: 1, activeProducts: 0 }, null).byKey.balance.ok).toBe(true);
    expect(run({ availableBalance: 0, largestAccountAvailable: 0, activeProducts: 0 }, null).byKey.balance.ok).toBe(false);
  });

  it('③ ④ ⑤ each ⚠️ → its own section of the settings, ready to add, with Loans.Setup', () => {
    const h = run({ activeProducts: 0, centersWithActiveVillage: 0, activeProjects: 0 });
    for (const [key, label, tab] of [['product', 'أنواع التمويل', 'loan-types'], ['place', 'المراكز والقرى', 'centers'], ['project', 'المشروعات', 'projects']] as const) {
      expect(h.byKey[key].ok).toBe(false);
      expect(h.byKey[key].link).toEqual({ label, path: '/finance/settings', query: { tab, new: '1' } });
    }
  });

  it('③ ④ ⑤ without Loans.Setup → ask the manager, no link', () => {
    const h = run({ activeProducts: 0, centersWithActiveVillage: 0, activeProjects: 0 }, null, { ...ALL, loansSetup: false });
    expect(h.byKey.product.text).toBe('اطلب من المدير المالي إضافة نوع تمويل');
    expect(h.byKey.place.text).toBe('اطلب من المدير المالي إضافة مركز وقرية');
    expect(h.byKey.project.text).toBe('اطلب من المدير المالي إضافة مشروع');
    expect([h.byKey.product, h.byKey.place, h.byKey.project].every((l) => l.link === null)).toBe(true);
  });

  it('no permission at all → every ⚠️ line asks the manager, no link anywhere', () => {
    const h = loanSetupHints('ok', { ...READY, activeAccounts: 0, availableBalance: 0, largestAccountAvailable: 0, activeProducts: 0, centersWithActiveVillage: 0, activeProjects: 0 }, null, NONE, money);
    expect(h.lines.every((l) => !l.ok && l.link === null)).toBe(true);
  });

  it('fundInactive, noAccess and error → never shown; the picker sentences still come from the same lines', () => {
    for (const state of ['fundInactive', 'noAccess', 'error'] as const) {
      const h = loanSetupHints(state, state === 'error' ? null : { ...READY, inScope: false, activeAccounts: 0, availableBalance: null, largestAccountAvailable: null }, null, ALL, money);
      expect(h.show).toBe(false);
      expect(h.byKey.account.text).toBe('أضف خزينة واختر الصندوق: صندوق القرض الحسن');
      expect(h.lines.some((l) => l.text.includes('ليس لديك وصول'))).toBe(false);
    }
  });

  it('loading → not shown', () => {
    expect(loanSetupHints('loading', null, null, ALL, money).show).toBe(false);
  });
});
