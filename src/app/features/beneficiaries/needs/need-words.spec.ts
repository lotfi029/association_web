import { executeAllLabel, executeManyTitle, needsSummary } from './need-words';

describe('need-words', () => {
  it('writes the summary in words, as the design does', () => {
    expect(needsSummary(3, 2)).toBe('ثلاثة جاهزة الآن، واثنان ينقصهما شيء منك.');
    expect(needsSummary(1, 1)).toBe('واحد جاهز الآن، وواحد ينقصه شيء منك.');
    expect(needsSummary(2, 0)).toBe('اثنان جاهزان الآن.');
    expect(needsSummary(0, 4)).toBe('أربعة ينقصها شيء منك.');
    expect(needsSummary(0, 0)).toBe('لا شيء ينتظرك الآن.');
  });

  it('counts in digits above ten', () => {
    expect(needsSummary(12, 0)).toBe('12 جاهزة الآن.');
    expect(executeAllLabel(11)).toBe('تنفيذ الكل معًا (11)');
    expect(executeManyTitle(11)).toBe('تنفيذ 11 احتياجًا');
  });

  it('names the button and the confirmation by the count', () => {
    expect(executeAllLabel(2)).toBe('تنفيذ الاثنين معًا');
    expect(executeAllLabel(3)).toBe('تنفيذ الثلاثة معًا');
    expect(executeAllLabel(200, 250)).toBe('تنفيذ أول 200 من 250 معًا');
    expect(executeAllLabel(null)).toBe('تنفيذ الجاهز معًا');
    expect(executeManyTitle(2)).toBe('تنفيذ احتياجين');
    expect(executeManyTitle(3)).toBe('تنفيذ ثلاثة احتياجات');
  });
});
