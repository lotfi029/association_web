import { AID_KINDS, PROFILE_SECTIONS, PROFILE_TABS, profilePlaceOf } from './profile-text';

describe('the family file in five tabs', () => {
  it('has five tabs, «الآن» first', () => {
    expect(PROFILE_TABS.map((t) => t.label)).toEqual(['الآن', 'الأفراد', 'المعيشة', 'المساعدات', 'المستندات والسجل']);
  });

  it('keeps each of the eleven old tabs as a section of one tab', () => {
    expect(PROFILE_SECTIONS.length).toBe(11);
    const tabs = PROFILE_TABS.map((t) => t.id as string);
    expect(PROFILE_SECTIONS.every((s) => tabs.includes(s.tab))).toBe(true);
  });

  it('opens a tab by its own address', () => {
    expect(profilePlaceOf('now')).toEqual({ tab: 'now', section: null });
    expect(profilePlaceOf('living')).toEqual({ tab: 'living', section: null });
    expect(profilePlaceOf('aid')).toEqual({ tab: 'aid', section: null });
    expect(profilePlaceOf('records')).toEqual({ tab: 'records', section: null });
  });

  it('opens an old address at its section', () => {
    expect(profilePlaceOf('general')).toEqual({ tab: 'now', section: 'general' });
    expect(profilePlaceOf('members')).toEqual({ tab: 'members', section: 'members' });
    expect(profilePlaceOf('money')).toEqual({ tab: 'living', section: 'money' });
    expect(profilePlaceOf('housing')).toEqual({ tab: 'living', section: 'housing' });
    expect(profilePlaceOf('research')).toEqual({ tab: 'living', section: 'research' });
    expect(profilePlaceOf('lendings')).toEqual({ tab: 'aid', section: 'lendings' });
    expect(profilePlaceOf('history')).toEqual({ tab: 'records', section: 'history' });
  });

  it('still reads the old drawer ids', () => {
    expect(profilePlaceOf('info')).toEqual({ tab: 'now', section: 'general' });
    expect(profilePlaceOf('fin')).toEqual({ tab: 'aid', section: 'sponsorships' });
    expect(profilePlaceOf('att')).toEqual({ tab: 'records', section: 'attachments' });
  });

  it('answers null for an unknown address', () => {
    expect(profilePlaceOf('nope')).toBeNull();
    expect(profilePlaceOf(null)).toBeNull();
  });

  it('lists the four kinds of aid, the needs first', () => {
    expect(AID_KINDS).toEqual(['needs', 'sponsorships', 'distributions', 'lendings']);
  });
});
