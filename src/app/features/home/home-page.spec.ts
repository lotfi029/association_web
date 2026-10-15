import { describe, expect, it } from 'vitest';
import { extraPendingCountListed, HOME_EXTRAS_PAGE } from './home-page';

describe('Home pending extras (KXW-6, P2/R3)', () => {
  it('reads one page of 20', () => {
    expect(HOME_EXTRAS_PAGE).toBe(20);
  });

  it('0 approvable rows on the page with xtrPend = 3 → the count row stays, no task rows', () => {
    expect(extraPendingCountListed(0, 3)).toBe(false);
  });

  it('drops the count row only when the rows shown cover the queue', () => {
    expect(extraPendingCountListed(3, 3)).toBe(true);
    expect(extraPendingCountListed(5, 9)).toBe(false);
    expect(extraPendingCountListed(0, null)).toBe(false);
  });
});
