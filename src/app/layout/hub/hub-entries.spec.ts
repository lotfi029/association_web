import { HubSideEntry, sideEntryVisible } from './hub-page';

/** R2W8: the hub lists a report entry only when the caller holds one of its `anyOf` (`HubPage.sideGroups`). */
const visible = (entries: readonly HubSideEntry[], has: (p: string) => boolean) => entries.filter((e) => sideEntryVisible(e, has));

describe('HubSideEntry.anyOf', () => {
  it('hides a report gated beyond its tab from a caller without the permission', () => {
    const entries: HubSideEntry[] = [{ key: 'position', label: 'ما نملكه وما علينا' }, { key: 'loan-fund', label: 'صندوق القرض الحسن', anyOf: ['Finance.Loans.View'] }];
    expect(visible(entries, () => false).map((e) => e.key)).toEqual(['position']);
    expect(visible(entries, (p) => p === 'Finance.Loans.View').map((e) => e.key)).toEqual(['position', 'loan-fund']);
  });
});
