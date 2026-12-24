import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { NAV_BADGE_SOURCES } from './nav-badge-source';
import { NavBadgeService } from './nav-badge.service';

describe('NavBadgeService: which counts are still awaited', () => {
  let answers: Record<string, Subject<number>>;
  let badges: NavBadgeService;

  beforeEach(() => {
    answers = { mine: new Subject(), other: new Subject() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: PermissionService, useValue: { has: (p: string) => p === 'Mine.View', hasAny: () => false } },
        {
          provide: NAV_BADGE_SOURCES,
          useValue: [
            { key: 'mine', permission: 'Mine.View', load: () => answers['mine'] },
            { key: 'other', permission: 'Other.View', load: () => answers['other'] },
          ],
        },
      ],
    });
    badges = TestBed.inject(NavBadgeService);
  });

  it('awaits a count until it is in, a zero included', () => {
    expect(badges.pending('mine')).toBe(true);
    answers['mine'].next(0);
    expect(badges.pending('mine')).toBe(false);
    expect(badges.count('mine')).toBe(0);
  });

  it('still awaits a count whose read failed: nobody knows it', () => {
    answers['mine'].error(new Error('offline'));
    expect(badges.pending('mine')).toBe(true);
  });

  it('awaits nothing the person may not read, nor a count nobody loads', () => {
    expect(badges.pending('other')).toBe(false);
    expect(badges.pending('unknown')).toBe(false);
  });
});
