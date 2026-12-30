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
  const [year, month, day] = value.slice(0, 10).split('-');
  return isolate(`${day}/${month}/${year}`);
}

/** MSP: the day and month only («dd/MM», isolated) - a chart axis label where the year is clear from context.
 * Never `formatDateOnly(...).slice(...)`: the isolate marks make the slice cut the wrong characters. */
export function formatDayMonth(value: string | null | undefined): string {
  if (!value) return '—';
  const [, month, day] = value.slice(0, 10).split('-');
  return isolate(`${day}/${month}`);
}

/** BS-W0: U+2066 LEFT-TO-RIGHT ISOLATE … U+2069 POP DIRECTIONAL ISOLATE. A formatted date in a plain string (a table
 * cell, an option label, a toast) can't carry `dir="ltr"`, so the string isolates itself: «17/10/2026 13:31» never
 * reorders inside an Arabic sentence. Templates use `<ams-date>` (a `dir="ltr"` span) instead. Exact text compares strip
 * the marks with `plainText()`. */
export const LTR_ISOLATE = '\u2066';
export const POP_ISOLATE = '\u2069';

export function isolate(text: string): string {
  return `${LTR_ISOLATE}${text}${POP_ISOLATE}`;
}

/** BS-W0 (W-R7): the text without bidi isolate marks (U+2066–U+2069), for exact compares in specs and proofs. */
export function plainText(text: string | null | undefined): string {
  return (text ?? '').replace(/[\u2066-\u2069]/g, '');
}

/** BS-W0: the one table of Arabic month names (the loan dashboard, depreciation and payroll used their own copies). */
export const MONTHS_AR = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
] as const;

/** «أكتوبر» for month 10 (1-based); `''` outside 1..12. */
export function monthNameAr(month: number): string {
  return MONTHS_AR[month - 1] ?? '';
}

/** «أكتوبر 2026» from `YYYY-MM` (or a `YYYY-MM-DD`, whose day is ignored). */
export function formatMonth(value: string | null | undefined): string {
  if (!value) return '—';
  const [year, month] = value.split('-');
  const name = monthNameAr(Number(month));
  return name ? `${name} ${year}` : '—';
}

/** A range «01/10/2026 – 31/10/2026», each side isolated. */
export function formatDateRange(from: string | null | undefined, to: string | null | undefined): string {
  return `${formatDateOnly(from)} – ${formatDateOnly(to)}`;
}

/** BS-W0 date field: the typed text → ISO. Accepts `dd/mm/yyyy` (or `-`, `.`), `yyyy-mm-dd` (a paste), Arabic-Indic
 * digits; returns `null` when it is not one real calendar date. */
export function parseDateText(text: string): string | null {
  const t = latinDigits(text).trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  let y: number, mo: number, d: number;
  if (m) {
    [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else {
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t);
    if (!m) return null;
    [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}

/** `mm/yyyy` (or `yyyy-mm`) → `YYYY-MM`, else `null`. */
export function parseMonthText(text: string): string | null {
  const t = latinDigits(text).trim();
  let m = /^(\d{4})[-/.](\d{1,2})$/.exec(t);
  let y: number, mo: number;
  if (m) {
    [y, mo] = [Number(m[1]), Number(m[2])];
  } else {
    m = /^(\d{1,2})[-/.](\d{4})$/.exec(t);
    if (!m) return null;
    [mo, y] = [Number(m[1]), Number(m[2])];
  }
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12) return null;
  return `${y}-${pad2(mo)}`;
}

/** ISO `YYYY-MM-DD` → the field's `dd/mm/yyyy` (no isolate marks: an input's own value). */
export function dateInputText(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** ISO `YYYY-MM` → `mm/yyyy`. */
export function monthInputText(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}/.test(iso)) return '';
  return `${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** The typing mask: keeps digits only (Arabic-Indic read as Latin) and inserts the slashes — `17102026` → `17/10/2026`,
 * `1710` → `17/10`. `month` masks `mm/yyyy`. */
export function maskDateDigits(text: string, mode: 'date' | 'month' = 'date'): string {
  const digits = latinDigits(text).replace(/\D/g, '').slice(0, mode === 'date' ? 8 : 6);
  if (mode === 'month') return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
  if (digits.length > 4) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  if (digits.length > 2) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return digits;
}

/** Arabic-Indic (U+0660–0669) and Persian (U+06F0–06F9) digits → Latin. */
export function latinDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (c) => String((c.charCodeAt(0) & 0xf) % 10));
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** `YYYY-MM-DD` ± days, by calendar arithmetic in UTC (no local timezone). */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = parseDateParts(iso);
  return new Date(Date.UTC(y, m, d + days)).toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` ± months, the day clamped to the target month's length. */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = parseDateParts(iso);
  const total = y * 12 + m + months;
  const ny = Math.floor(total / 12);
  const nm = total - ny * 12 + 1;
  return `${ny}-${pad2(nm)}-${pad2(Math.min(d, daysInMonth(ny, nm)))}`;
}

/** 0 = Sunday … 6 = Saturday, for a `YYYY-MM-DD`. */
export function weekdayOf(iso: string): number {
  return new Date(Date.UTC(...parseDateParts(iso))).getUTCDay();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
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

/** How long ago a day was, as said: «اليوم», «أمس», «منذ 12 يومًا», «منذ شهرين», «منذ 5 أشهر». A day still to come is its date. */
export function daysAgo(date: string, today = todayCairo()): string {
  const days = inclusiveDayCount(date, today) - 1;
  if (days < 0) return formatDateOnly(date);
  if (days < 2) return days === 0 ? 'اليوم' : 'أمس';
  if (days < 30) return `منذ ${countAr(days, 'يوم', 'يومين', 'أيام', 'يومًا')}`;
  const [y0, m0, d0] = parseDateParts(date);
  const [y1, m1, d1] = parseDateParts(today);
  const months = Math.max(1, (y1 - y0) * 12 + m1 - m0 - (d1 < d0 ? 1 : 0));
  if (months < 12) return `منذ ${countAr(months, 'شهر', 'شهرين', 'أشهر', 'شهرًا')}`;
  return `منذ ${countAr(Math.floor(months / 12), 'سنة', 'سنتين', 'سنوات', 'سنة')}`;
}

/** A count with its noun: the one, the two, 3-10 and 11 and over («فرد»، «فردان»، «5 أفراد»، «12 فردًا»). */
export function countAr(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  const rest = n % 100;
  return `${n} ${rest >= 3 && rest <= 10 ? few : rest >= 11 ? many : one}`;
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
  return isolate(`${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`);
}

/** The time of an instant in Cairo, `HH:mm`, where its day is said beside it. */
export function cairoTimeOf(value: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: CAIRO_TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value));
}

/** The Cairo-local calendar date of an instant, as `YYYY-MM-DD` (for a date-only display of a `*AtUtc`). */
export function cairoDateOf(value: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO_TZ }).format(new Date(value));
}

/** The date-range shortcuts (`ams-date-range`): ids and their ISO range for a given Cairo `today`. */
export type DateRangePreset = 'today' | 'yesterday' | 'last7' | 'thisMonth' | 'lastMonth' | 'yearStart';

export const DATE_RANGE_PRESETS: readonly DateRangePreset[] = ['today', 'yesterday', 'last7', 'thisMonth', 'lastMonth', 'yearStart'];

/** One shortcut's `{ from, to }` (inclusive), computed from `today` by string arithmetic only. */
export function datePresetRange(preset: DateRangePreset, today: string): { readonly from: string; readonly to: string } {
  const monthStart = `${today.slice(0, 7)}-01`;
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case 'last7':
      return { from: addDays(today, -6), to: today };
    case 'thisMonth':
      return { from: monthStart, to: today };
    case 'lastMonth':
      return { from: addMonths(monthStart, -1), to: addDays(monthStart, -1) };
    case 'yearStart':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
}
