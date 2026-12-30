/**
 * W8 (Finance 1). `/api/finance/settings` — read verbatim from `Finance.Contracts/Settings/FinanceSettingContracts.cs`
 * (`FinanceSettingItem`), under `Finance.Settings.Manage`.
 * `value` is a plain string (bools as `true`/`false`); `description` is English on the wire and is never rendered.
 */
export interface FinanceSettingItem {
  readonly key: string;
  readonly value: string;
  readonly category: string;
  readonly description: string | null;
  readonly modifiedAt: string | null;
  readonly modifiedBy: string | null;
}

/** The keys seeded by the API (read live, W8). */
export const FINANCE_SETTING_KEYS = {
  /** The account every money need starts with (an account id or `(none)`). */
  NeedsDefaultAccountId: 'Finance.Needs.DefaultAccountId',
  RequireDifferentApprover: 'Finance.RequireDifferentApprover',
  SponsorshipGraceDays: 'Finance.SponsorshipGraceDays',
  AttachmentMaxMb: 'Finance.AttachmentMaxMb',
  AttachmentAllowedExtensions: 'Finance.AttachmentAllowedExtensions',
  CashDenominations: 'Finance.CashDenominations',
  AccountsCheckAfterDays: 'Finance.Accounts.CheckAfterDays',
  // Rev. 2 (D-R2-18; R2W7 — before, these read «إعداد آخر»). RAP (2026-12): Finance.Assets.MinValue is retired (the API
  // no longer returns it).
  LoansDaysToExecution: 'Finance.Loans.DaysToExecution',
  LoansLateGraceDays: 'Finance.Loans.LateGraceDays',
  // SPM (plan §2, §4.5): the shown-month switch day, 1-28, default 20.
  SponsorshipsMonthSwitchDay: 'Finance.Sponsorships.MonthSwitchDay',
} as const;

/** The least and the most of «مهلة الجرد والمطابقة», as the API checks them. */
export const CHECK_AFTER_DAYS_BOUNDS = { min: 1, max: 365 } as const;

/** The stored form of "no date" (`FinanceSettingKeys.NoDate`): the API refuses a blank value. */
export const FINANCE_SETTING_NO_DATE = '(none)';
