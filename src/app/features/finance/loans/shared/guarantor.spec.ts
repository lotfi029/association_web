import { describe, expect, it } from 'vitest';
import { readGuarantor } from './guarantor';

describe('the guarantor as typed', () => {
  it('nothing typed: none', () => expect(readGuarantor(' ', '', '  ')).toEqual({ guarantor: null, nameless: false }));
  it('trimmed; an empty field is null', () =>
    expect(readGuarantor(' سامي ', '', ' 010 ')).toEqual({ guarantor: { name: 'سامي', nationalId: null, phone: '010' }, nameless: false }));
  it('a national ID or a phone with no name is said, never dropped in silence', () => {
    expect(readGuarantor(' ', '29001011234567', '').nameless).toBe(true);
    expect(readGuarantor('', '', '010').nameless).toBe(true);
  });
});
