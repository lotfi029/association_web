import { describe, expect, it } from 'vitest';
import { SETTING_GROUPS, settingProblem } from './inventory-settings';

/** The bounds of the API (`UpdateInventorySetting.cs`), said beside the save button before anything is sent. */
describe('settingProblem', () => {
  const problem = (label: string, value: number | null) => settingProblem(SETTING_GROUPS.flatMap((g) => g.fields).find((f) => f.label === label)!, value);

  it.each([
    ['فحص حد الطلب كل (دقيقة)', 0, 10080],
    ['المدة المعتادة (يوم)', 1, 3650],
    ['«قرب الموعد» قبل (يوم)', 0, 365],
    ['«مفتوحة منذ مدة طويلة» بعد (يوم)', 1, 3650],
  ])('«%s» is a whole number from %d to %d', (label, min, max) => {
    const said = `${label}: عدد صحيح من ${min} إلى ${max}.`;
    expect(problem(label, min)).toBeNull();
    expect(problem(label, max)).toBeNull();
    expect(problem(label, min - 1)).toBe(said);
    expect(problem(label, max + 1)).toBe(said);
    expect(problem(label, min + 0.5)).toBe(said);
    expect(problem(label, null)).toBe(said);
  });
});
