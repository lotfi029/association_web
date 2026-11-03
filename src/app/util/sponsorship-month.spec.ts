import { describe, expect, it } from 'vitest';
import {
  monthStatusLabel,
  monthStatusVariant,
  needLineStatusLabel,
  needLineStatusVariant,
  priorityLabel,
  priorityTone,
  sponsorStatusLabel,
  sponsorStatusVariant,
} from './sponsorship-month';

describe('sponsorship-month', () => {
  it('keeps the old thisMonthStatus words (RD2-R1)', () => {
    expect(monthStatusLabel('Paid')).toBe('مدفوع');
    expect(monthStatusLabel('Late')).toBe('متأخر');
    expect(monthStatusLabel('Partial')).toBe('مدفوع جزئيًا');
    expect(monthStatusLabel('Due')).toBe('مستحق');
    expect(monthStatusLabel('None')).toBe('—');
    expect(monthStatusLabel(null)).toBe('—');
    expect(monthStatusVariant('Due')).toBe('info');
    expect(monthStatusVariant('Paid')).toBe('success');
  });

  it('maps the SPM sponsor status (UI spec §1)', () => {
    expect(sponsorStatusLabel('None')).toBe('لا مطلوب');
    expect(sponsorStatusLabel('Paid')).toBe('مدفوع');
    expect(sponsorStatusLabel('Partial')).toBe('جزئي');
    expect(sponsorStatusLabel('Late')).toBe('لم يدفع · متأخر');
    expect(sponsorStatusLabel('Unpaid')).toBe('لم يدفع بعد');
    expect(sponsorStatusLabel('x')).toBe('—');
    expect(sponsorStatusVariant('None')).toBe('neutral');
    expect(sponsorStatusVariant('Paid')).toBe('success');
    expect(sponsorStatusVariant('Partial')).toBe('warning');
    expect(sponsorStatusVariant('Late')).toBe('danger');
    expect(sponsorStatusVariant('Unpaid')).toBe('neutral');
    expect(monthStatusLabel('Unpaid')).toBe('لم يدفع بعد');
  });

  it('maps need line status and priority', () => {
    expect(needLineStatusLabel('InProgress')).toBe('مكفول');
    expect(needLineStatusLabel('Waiting')).toBe('انتظار');
    expect(needLineStatusVariant('Waiting')).toBe('warning');
    expect(needLineStatusVariant('Cancelled')).toBe('neutral');
    expect(priorityLabel('Urgent')).toBe('عاجل');
    expect(priorityLabel('Normal')).toBe('عادي');
    expect(priorityTone('Urgent')).toBe('danger');
  });
});
