import { describe, expect, it } from 'vitest';
import { settingValueError } from './inventory-settings-page';

describe('settingValueError (KXW-4, W11)', () => {
  it('the extras limit is an invariant decimal ≥ 0', () => {
    expect(settingValueError('Kitchen.ExtraApprovalLimit', '300')).toBeNull();
    expect(settingValueError('Kitchen.ExtraApprovalLimit', '12.375')).toBeNull();
    expect(settingValueError('Kitchen.ExtraApprovalLimit', '-1')).toBe('أدخل رقمًا (مثل 300 أو 12.5).');
    expect(settingValueError('Kitchen.ExtraApprovalLimit', '1,5')).toBe('أدخل رقمًا (مثل 300 أو 12.5).');
    expect(settingValueError('Kitchen.ExtraApprovalLimit', 'null')).toBe('أدخل رقمًا (مثل 300 أو 12.5).');
  });

  it('the extras percent is 0–100', () => {
    expect(settingValueError('Kitchen.ExtraApprovalPercent', '0')).toBeNull();
    expect(settingValueError('Kitchen.ExtraApprovalPercent', '100')).toBeNull();
    expect(settingValueError('Kitchen.ExtraApprovalPercent', '101')).toBe('النسبة من 0 إلى 100.');
  });

  it('INV3: the threshold and the low-stock interval keep the API bounds', () => {
    expect(settingValueError('Inventory.AdjustmentApprovalThreshold', '1000000000')).toBeNull();
    expect(settingValueError('Inventory.AdjustmentApprovalThreshold', '1000000001')).toBe('القيمة أكبر من الحد المسموح (1,000,000,000).');
    expect(settingValueError('Inventory.LowStockCheckIntervalMinutes', '10080')).toBeNull();
    expect(settingValueError('Inventory.LowStockCheckIntervalMinutes', '10081')).toBe('عدد دقائق صحيح من 0 إلى 10080.');
    expect(settingValueError('Inventory.LowStockCheckIntervalMinutes', '1.5')).toBe('عدد دقائق صحيح من 0 إلى 10080.');
  });

  it('leaves every other key to the server', () => {
    expect(settingValueError('Inventory.RequireDistributionProof', 'x')).toBeNull();
  });
});
