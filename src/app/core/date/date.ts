/**
 * `DateOnly`/`TimeOnly` never round-trip through a JS `Date` (G3's rule) — `LeaveRequest.StartDate`
 * is the local calendar date the employee picked, with no timezone of its own, and
 * `new Date("2026-09-21")` / `.toISOString()` shifts by the browser's offset. In Cairo (UTC+2/+3,
 * always ahead of UTC) that can move a hire date or a leave date back a day. The backend fixed
 * exactly this bug for its own "what is today" computation in FIX-8 (`LeaveCalendar.cs`) by
 * deriving the local calendar date from `Africa/Cairo`, never from a client clock or from UTC.
 * This file is the client-side mirror of that fix.
 */

const CAIRO_TZ = 'Africa/Cairo';

/** Today's date in Egypt local time, as `YYYY-MM-DD` — for "this month" filter defaults and any
 * other place the client needs "today" to agree with what the server means by it. Never derive
 * this from `new Date()` + the browser's own timezone. */
export function todayCairo(): string {
  // en-CA locale formats as YYYY-MM-DD directly, with western digits, in one call — no manual
  // zero-padding needed.
  return new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO_TZ }).format(new Date());
}

/** The first day of the current Cairo-local month, as `YYYY-MM-DD`. */
export function monthStartCairo(): string {
  const today = todayCairo();
  return `${today.slice(0, 7)}-01`;
}

/** The current Cairo-local year. */
export function currentYearCairo(): number {
  return Number(todayCairo().slice(0, 4));
}

/** Formats a `DateOnly` string (`YYYY-MM-DD`) for display, without ever constructing a `Date`
 * from it — string surgery only, so no timezone can be introduced. */
export function formatDateOnly(value: string | null | undefined): string {
  if (!value) return '—';
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

/** Formats a `TimeOnly` string (`HH:mm:ss`) for display as `HH:mm`. */
export function formatTimeOnly(value: string | null | undefined): string {
  if (!value) return '—';
  return value.slice(0, 5);
}

/** `DateOnly` inclusive day-count between two `YYYY-MM-DD` strings — mirrors
 * `LeaveRequest.Create`'s own `endDate.DayNumber - startDate.DayNumber + 1` (calendar days, no
 * weekend/holiday exclusion), used to preview a request's day count client-side before submit. */
export function inclusiveDayCount(startDate: string, endDate: string): number {
  const start = Date.UTC(...parseDateParts(startDate));
  const end = Date.UTC(...parseDateParts(endDate));
  return Math.round((end - start) / 86_400_000) + 1;
}

function parseDateParts(value: string): [number, number, number] {
  const [year, month, day] = value.split('-').map(Number);
  return [year, month - 1, day];
}
