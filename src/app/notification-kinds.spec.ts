import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { PermissionService } from '@core/permissions/permission.service';
import type { NotificationKinds } from '@data/notifications/notification.model';
import { KINDS_BY_MODULE, KIND_WORDS } from '@features/notifications/settings/notification-words';
import { notificationKinds } from './notification-kinds';
import { employeeNotificationKinds } from './notification-kinds-employees';
import { familyNotificationKinds } from './notification-kinds-families';
import { financeNotificationKinds } from './notification-kinds-finance';
import { inventoryNotificationKinds } from './notification-kinds-inventory';
import { kitchenLineNotificationKinds } from './notification-kinds-kitchen-lines';
import { kitchenMealNotificationKinds } from './notification-kinds-kitchen-meals';
import { sponsorshipNotificationKinds } from './notification-kinds-sponsorships';

/** The numbers of the kinds stand in two tables: what a notification opens (`notification-kinds-*.ts`), and how the settings name it
 * (`notification-words.ts`). A number added or changed in one alone fails here. */
describe('the numbers of the notification kinds', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(),
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, employeeId: () => 'e1' } },
        { provide: CLOSE_PROGRAM, useValue: { open: () => undefined } },
      ],
    }),
  );
  afterEach(() => TestBed.resetTestingModule());
  const numbers = (table: object) => Object.keys(table).map(Number).sort((a, b) => a - b);
  const made = (kinds: () => NotificationKinds) => numbers(TestBed.runInInjectionContext(kinds));

  it('what opens is what the settings name', () => {
    expect(made(notificationKinds)).toEqual(numbers(KIND_WORDS));
  });

  it.each([
    ['sponsorships', [sponsorshipNotificationKinds]],
    ['families', [familyNotificationKinds]],
    ['inventory', [inventoryNotificationKinds]],
    ['kitchen', [kitchenLineNotificationKinds, kitchenMealNotificationKinds]],
    ['finance', [financeNotificationKinds]],
  ] as const)('%s: a kind of its file is named under it', (module, files) => {
    const named = numbers(KINDS_BY_MODULE[module]);
    expect(files.flatMap((f) => made(f)).filter((n) => !named.includes(n))).toEqual([]);
  });

  it('employees: a kind of its file is an employee\'s, or one\'s own', () => {
    const named = numbers({ ...KINDS_BY_MODULE['employees'], ...KINDS_BY_MODULE['me'] });
    expect(made(employeeNotificationKinds).filter((n) => !named.includes(n))).toEqual([]);
  });
});
