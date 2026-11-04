import { HttpErrorResponse } from '@angular/common/http';
import { money } from '@core/format/format';
import { todayCairo } from '@util/date';
import type { WizardProblem } from '@ui/form-wizard/form-wizard';

/**
 * SPM (UI spec §5): helpers the monthly forms share. Months travel as ISO dates, the first of the month (`2026-11-01`);
 * `ams-field kind="month"` speaks `YYYY-MM`.
 */

/** `YYYY-MM` / `YYYY-MM-DD` → `YYYY-MM-01` (or null). */
export function monthIso(value: string | null | undefined): string | null {
  if (!value || value.length < 7) return null;
  return `${value.slice(0, 7)}-01`;
}

/** `YYYY-MM-DD` → `YYYY-MM` for `ams-field kind="month"` (or ''). */
export function monthField(value: string | null | undefined): string {
  return value && value.length >= 7 ? value.slice(0, 7) : '';
}

/** The first of the current (Cairo) month. */
export function currentMonthIso(): string {
  return `${todayCairo().slice(0, 7)}-01`;
}

/** `2026-11-01` ± n months → `YYYY-MM-01`. */
export function shiftMonth(iso: string, by: number): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7)) - 1 + by;
  const year = y + Math.floor(m / 12);
  const month = ((m % 12) + 12) % 12;
  return `${year}-${String(month + 1).padStart(2, '0')}-01`;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** A money figure for a message («1,500.00 ج.م.»). */
export const m = money;

/** The ProblemDetails of a failed call (the wizard's `applyServerError` shape). */
export function problemOf(error: unknown): WizardProblem | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const body: unknown = error.error;
  if (!body || typeof body !== 'object') return null;
  const b = body as { title?: unknown; detail?: unknown; errors?: unknown };
  return {
    title: typeof b.title === 'string' ? b.title : null,
    detail: typeof b.detail === 'string' ? b.detail : null,
    errors: b.errors && typeof b.errors === 'object' ? (b.errors as Record<string, readonly string[]>) : null,
  };
}

/**
 * A failed save → the field it belongs to (a code in `codes`, else the first validation key mapped through `keys`), and
 * the server's Arabic text. An unmapped error is `{ field: null }` (shown above the footer).
 */
export function fieldOfError(
  error: unknown,
  codes: Readonly<Record<string, string>>,
  keys: Readonly<Record<string, string>> = {},
  fallback = 'تعذّر الحفظ.',
): { readonly field: string | null; readonly message: string } {
  const p = problemOf(error);
  if (!p) return { field: null, message: fallback };
  const detail = p.detail ?? fallback;
  if (p.title && codes[p.title]) return { field: codes[p.title], message: detail };
  for (const [k, msgs] of Object.entries(p.errors ?? {})) {
    const key = k.charAt(0).toLowerCase() + k.slice(1);
    const field = keys[key] ?? keys[k];
    if (field) return { field, message: msgs[0] ?? detail };
  }
  const firstValidation = Object.values(p.errors ?? {})[0]?.[0];
  return { field: null, message: firstValidation ?? detail };
}

/** UI spec §5: the shared validation texts. */
export const MSG = {
  sponsor: 'اختر الكافل.',
  household: 'اختر المستفيد.',
  line: 'اختر بندًا أو «بدون بند».',
  positive: 'أدخل مبلغًا أكبر من صفر.',
  paid: 'أدخل المبلغ المدفوع.',
  monthly: 'أدخل المبلغ الشهري.',
  notAbovePaid: 'لا يزيد على المبلغ المدفوع.',
  notAboveRemaining: (x: number) => `لا يزيد على المتبقي لهذا الشهر (${money(x)}).`,
  between: (x: number) => `أدخل مبلغًا بين 1 و ${money(x)}.`,
  month: 'اختر الشهر.',
  date: 'أدخل التاريخ.',
  futureDate: 'التاريخ لا يكون بعد اليوم.',
  account: 'اختر الحساب.',
  fund: 'اختر الصندوق.',
  category: 'اختر نوع الكفالة.',
  cents: 'المبلغ بمنزلتين عشريتين على الأكثر.',
} as const;

/**
 * After a failed save: the dialog's buttons were disabled while the request ran, so the focus fell to `<body>` (and
 * Escape no longer reached the dialog). Puts it back on the first invalid field, else the dialog's primary button.
 */
export function refocusAfterError(host: HTMLElement): void {
  setTimeout(() => {
    const panel = host.querySelector<HTMLElement>('[role="dialog"]');
    if (!panel) return;
    const target =
      panel.querySelector<HTMLElement>('[aria-invalid="true"]:is(input, select, textarea, button)') ??
      panel.querySelector<HTMLElement>('[data-testid="dialog-save"] button');
    target?.focus();
  });
}
