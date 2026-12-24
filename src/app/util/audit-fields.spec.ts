import { describe, expect, it } from 'vitest';
import { auditActionText } from './audit-labels';
import { type AuditChange, auditRows } from './audit-fields';
import { plainText } from './date';

const change = (over: Partial<AuditChange>): AuditChange => ({ action: 'Update', changedColumns: [], oldValues: null, newValues: null, ...over });
const shown = (c: AuditChange): string[][] => auditRows(c).map((r) => [r.label, plainText(r.before.text), plainText(r.after.text)]);
/** One changed field's value after the change. */
const after = (column: string, value: unknown) => auditRows(change({ changedColumns: [column], newValues: { [column]: value } }))[0].after;

describe('auditRows: a change in words', () => {
  it('names each changed field in Arabic, with its value before and after', () => {
    expect(shown(change({ changedColumns: ['Phone', 'IsActive'], oldValues: { Phone: null, IsActive: true }, newValues: { Phone: '0100', IsActive: false } }))).toEqual([
      ['الهاتف', '—', '0100'],
      ['مفعّل', 'نعم', 'لا'],
    ]);
  });

  it('names the two lines of the sign-in page', () => {
    expect(shown(change({ changedColumns: ['SignInLine1', 'SignInLine2'], oldValues: { SignInLine1: null, SignInLine2: 'قديم' }, newValues: { SignInLine1: 'جديد', SignInLine2: null } }))).toEqual([
      ['السطر الأول في صفحة الدخول', '—', 'جديد'],
      ['السطر الثاني في صفحة الدخول', 'قديم', '—'],
    ]);
  });

  it('never shows an id or a stored name: a reference, a snapshot, a hidden value and an unknown field are said in words', () => {
    expect(after('WarehouseId', '0193a000-0000-7000-8000-000000000042').text).toBe('سجل مرتبط');
    expect(after('SocialStatusFilter', '["0193a000-0000-7000-8000-000000000042"]').text).toBe('سجل مرتبط');
    expect(after('deleteSnapshot', { Id: 'x' }).text).toBe('تفاصيل محفوظة');
    expect(after('PasswordHash', '***').text).toBe('مخفي');
    expect(shown(change({ changedColumns: ['SomethingNew'], newValues: { SomethingNew: 1 } }))[0][0]).toBe('حقل آخر');
  });

  it('writes dates and times as the app does, Latin text left to right, and a choice by its number', () => {
    expect(plainText(after('DueDate', '2026-12-05').text)).toBe('05/12/2026');
    expect(plainText(after('SentAtUtc', '2026-12-24T08:42:00Z').text)).toBe('24/12/2026 10:42');
    expect(after('NameLatin', 'Rowad').ltr).toBe(true);
    expect(after('NameAr', 'رواد').ltr).toBe(false);
    expect(after('Status', 2).text).toBe('خيار رقم 2');
    expect(after('MembersCount', 0).text).toBe('0');
  });

  it('leaves out what only the system writes, and the empty fields of a new or deleted record', () => {
    expect(shown(change({ changedColumns: ['UpdatedAtUtc', 'Notes', 'xmin'], newValues: { Notes: 'تم', xmin: 5 } }))).toEqual([['الملاحظات', '—', 'تم']]);
    expect(shown(change({ action: 'Create', newValues: { Id: 'x', NameAr: 'أرز', Notes: null } }))).toEqual([['الاسم', '—', 'أرز']]);
    expect(shown(change({ action: 'Delete', oldValues: { NameAr: 'أرز', Notes: '' } }))).toEqual([['الاسم', 'أرز', '—']]);
  });
});

describe('auditActionText', () => {
  it('counts the fields of an edit, and says the rest by one word', () => {
    expect([1, 2, 3, 11].map((n) => auditActionText('Update', n))).toEqual(['تعديل حقل', 'تعديل حقلين', 'تعديل 3 حقول', 'تعديل 11 حقلًا']);
    expect([auditActionText('Update', 0), auditActionText('Create', 9), auditActionText('Delete', 9), auditActionText('Other', 1)]).toEqual(['تعديل', 'إضافة', 'حذف', 'تغيير']);
  });
});
