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

/** D1 (design v2 topbar/home): today in Egypt local time as an Arabic long date with western digits — «الأربعاء، 30
 * سبتمبر» (`withYear` adds the year). Always from `Africa/Cairo`, never the browser's own zone. */
export function longDateCairo(withYear = false): string {
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: CAIRO_TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
  }).format(new Date());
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

/** Converts a Cairo-local wall-clock instant into a UTC ISO string, without hardcoding Cairo's
 * offset (it has changed historically, and `Intl` already knows the current rule) — the same
 * double-format trick `todayCairo()` uses, run in reverse: guess the instant as if the wall clock
 * were UTC, see what that guess actually renders as in Cairo, then correct by the difference. */
function cairoWallClockToUtcIso(dateOnly: string, hour: number, minute: number, second: number): string {
  const [year, month, day] = parseDateParts(dateOnly);
  const guessUtcMs = Date.UTC(year, month, day, hour, minute, second);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CAIRO_TZ,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(guessUtcMs));
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const renderedHour = get('hour') % 24; // Intl can render midnight as "24" with hour12: false.
  const asIfUtcMs = Date.UTC(get('year'), get('month') - 1, get('day'), renderedHour, get('minute'), get('second'));
  const offsetMs = asIfUtcMs - guessUtcMs;
  return new Date(guessUtcMs - offsetMs).toISOString();
}

/** The last instant of `dateOnly` (a `YYYY-MM-DD` the user picked, e.g. for a permission
 * override's expiry) in Cairo local time, as a `DateTimeOffset`-compatible UTC ISO string.
 * `expiresAt` is a real instant, not a `DateOnly` — sending a bare `2026-09-21` risks the API
 * parsing it as UTC midnight, which is already in the past in Cairo (UTC+2/+3) and fails
 * `Permission.ExpiryMustBeInFuture` on a date the user believes is still upcoming. */
export function cairoEndOfDayInstant(dateOnly: string): string {
  return cairoWallClockToUtcIso(dateOnly, 23, 59, 59);
}

/** Formats a `DateTimeOffset` ISO instant for display in Cairo local time as `DD/MM/YYYY HH:mm`.
 * `formatDateOnly`'s string-surgery approach does not apply here — this value carries a real
 * instant, not a calendar date with no timezone of its own, and doing hyphen surgery on it would
 * render `2026-09-21T21:59:59.000Z` as garbage (`21T21:59:59.000Z/09/2026`). */
export function formatInstantCairo(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: CAIRO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}
