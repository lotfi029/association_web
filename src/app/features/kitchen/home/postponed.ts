import { addDays } from '@util/date';

/** decision key → the day it shows again (ISO). The key holds the decision's facts, so a changed decision is a new one. */
export type Postponed = Readonly<Record<string, string>>;

/** Where this browser keeps a person's own; the value is a `Postponed`. */
export const postponedKey = (employeeId: string): string => `ams.kitchen.home.postponed.${employeeId}`;

/** What the browser had, whatever it is: only the days in it count. */
export function postponedFrom(stored: unknown): Postponed {
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return {};
  return Object.fromEntries(Object.entries(stored).filter(([, day]) => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)));
}

export function isPostponed(kept: Postponed, key: string, today: string): boolean {
  return Object.hasOwn(kept, key) && kept[key] > today;
}

/** Hides `key` until tomorrow, and forgets the ones whose day has come. */
export function postpone(kept: Postponed, key: string, today: string): Postponed {
  return { ...Object.fromEntries(Object.entries(kept).filter(([, day]) => day > today)), [key]: addDays(today, 1) };
}
