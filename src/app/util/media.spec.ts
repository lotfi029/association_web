import { DESKTOP_QUERY, NARROW_QUERY, PHONE_QUERY } from './media';

/** RD2 (M1). The cross-file half - DESKTOP_QUERY = the sidebar's forced-rail upper bound + 1, NARROW/PHONE = the mixins -
 * is `scripts/rd2/check-media.mjs` (the unit-test bundler can't import another file's source text). */
describe('RD2 media queries (M1)', () => {
  it('desktop is 1200px and up (above the sidebar forced-rail band 901-1199)', () => {
    expect(DESKTOP_QUERY).toBe('(min-width: 1200px)');
  });

  it('narrow is bp-narrow (900) and phone is bp-phone (560)', () => {
    expect(NARROW_QUERY).toBe('(max-width: 900px)');
    expect(PHONE_QUERY).toBe('(max-width: 560px)');
  });
});
