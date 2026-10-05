import { describe, expect, it } from 'vitest';
import { ENUM_LABELS, enumLabel, enumOptions } from './enum-labels';

describe('enum-labels registry (W0)', () => {
  it('labels every permission module and entity of the 200-permission catalog in Arabic', () => {
    expect(enumLabel('permissionModule', 'Finance')).toBe('الحسابات');
    expect(enumLabel('permissionEntity', 'Kitchen.Seasons')).toBe('مواسم المطبخ');
    expect(Object.keys(ENUM_LABELS.permissionModule)).toHaveLength(6);
    expect(Object.keys(ENUM_LABELS.permissionEntity)).toHaveLength(56);
  });

  it('never falls back to the raw Latin value', () => {
    expect(enumLabel('permissionModule', 'Unknown')).toBe('—');
    expect(enumLabel('permissionModule', null)).toBe('—');
  });

  it('builds select options in declaration order', () => {
    expect(enumOptions('permissionModule')[0]).toEqual({ value: 'HR', label: 'الموارد البشرية' });
  });

  it('has no Latin letters in any label', () => {
    for (const registry of Object.values(ENUM_LABELS)) {
      for (const label of Object.values(registry as Record<string, string>)) expect(label).not.toMatch(/[A-Za-z]/);
    }
  });
});
