import type { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { leaveGuard } from './leave-guard';

const to = (url: string): RouterStateSnapshot => ({ url }) as RouterStateSnapshot;

describe('leaveGuard', () => {
  const stays = { mayLeave: () => false };
  const go = (url: string): unknown => leaveGuard(stays, {} as ActivatedRouteSnapshot, to('/form'), to(url));

  it('asks the page, whatever the way out', () => {
    expect(go('/home')).toBe(false);
    expect(go('/login-history')).toBe(false);
  });

  it('never keeps a page open once the session is over or stopped', () => {
    expect(go('/login')).toBe(true);
    expect(go('/login?returnUrl=%2Fhome')).toBe(true);
    expect(go('/change-password')).toBe(true);
  });
});
