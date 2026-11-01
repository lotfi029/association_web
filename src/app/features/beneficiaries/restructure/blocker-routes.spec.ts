import { describe, expect, it } from 'vitest';
import { canOpen, pageForPath } from '@core/nav/ia';
import { BLOCKER_PAGE, blockerPage } from './blocker-routes';

// E4: a wrong path or tab would silently turn every blocker link into plain text. (Kept beside the routes rather than in
// core/nav/ia.spec.ts: the lint boundaries forbid core from importing a feature, specs included.)
describe('FAM-W3a E4: blocker routes', () => {
  it.each(Object.entries(BLOCKER_PAGE))('%s resolves to a real page and tab an all-permissions holder can open', (_code, { path, tab }) => {
    const page = pageForPath(path);
    expect(page, path).not.toBeNull();
    expect(page!.tabs.some((t) => t.id === tab), `${path} has tab ${tab}`).toBe(true);
    expect(canOpen(path, () => true, tab)).toBe(true);
  });

  it('an unknown code has no page', () => {
    expect(blockerPage('somethingNew')).toBeNull();
    expect(blockerPage('openLoan')).toEqual(BLOCKER_PAGE['openLoan']);
  });
});
