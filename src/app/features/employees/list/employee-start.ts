import { computed } from '@angular/core';
import { drawerParam } from '@core/router/drawer-param';

/** Where the window of a person opens past «الملف». */
export interface EmployeeStart {
  readonly tab: 'access' | 'exceptions';
  readonly step?: 'role' | 'reset';
}

/** `?open=<id>&do=…` opens the person at what they need (a notification does, association_docs#303). It is only opened, never done: a
 * locked account shows «فك القفل» above its tabs. */
const STARTS: Readonly<Record<string, EmployeeStart>> = {
  unlock: { tab: 'access' },
  role: { tab: 'access', step: 'role' },
  password: { tab: 'access', step: 'reset' },
  exceptions: { tab: 'exceptions' },
};

export interface EmployeeStartParam {
  readonly start: () => EmployeeStart | null;
  /** The address no longer asks for it, so a reload opens the person alone. */
  taken(): void;
}

/** Reads `do` on the current page. Call it in an injection context. */
export function employeeStartParam(): EmployeeStartParam {
  const asked = drawerParam('do');
  return {
    start: computed(() => {
      const value = asked.id();
      return value && Object.hasOwn(STARTS, value) ? STARTS[value] : null;
    }),
    taken: () => asked.close(),
  };
}
