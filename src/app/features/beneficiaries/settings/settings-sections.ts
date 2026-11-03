import type { CaseLookupKind } from '@data/beneficiaries/models/case-data.model';
import type { FamilyLookupKind } from '@data/beneficiaries/models/beneficiary.model';

/** RD2 (redesign v2, A4, plan §3.2): the sections of «إعدادات المستفيدين والكفلاء» - the ids are the URL segments
 * (`/beneficiaries/settings/<id>`) and the IA tab ids (`ia.ts` page `bset`). */
export type SettingsSource =
  | { readonly kind: 'case'; readonly lookup: CaseLookupKind }
  | { readonly kind: 'family'; readonly lookup: FamilyLookupKind }
  | { readonly kind: 'social' }
  | { readonly kind: 'caseType' }
  | { readonly kind: 'priority' }
  | { readonly kind: 'tree' };

export interface SettingsSection {
  readonly id: string;
  readonly title: string;
  readonly group: string;
  readonly source: SettingsSource;
  /** The singular used in the dialog title («إضافة محافظة»). */
  readonly item: string;
}

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: 'gov', title: 'المحافظات', group: 'العنوان الموحّد', item: 'محافظة', source: { kind: 'case', lookup: 'governorates' } },
  { id: 'centers', title: 'المراكز والأقسام', group: 'العنوان الموحّد', item: 'مركز / قسم', source: { kind: 'case', lookup: 'centers' } },
  { id: 'villages', title: 'القرى والشياخات', group: 'العنوان الموحّد', item: 'قرية / شياخة', source: { kind: 'case', lookup: 'villages' } },
  { id: 'ct', title: 'أنواع الحالة', group: 'بيانات المستفيد', item: 'نوع حالة', source: { kind: 'caseType' } },
  { id: 'prio', title: 'الأولويات', group: 'بيانات المستفيد', item: 'أولوية', source: { kind: 'priority' } },
  { id: 'is', title: 'حالات الدخل', group: 'بيانات المستفيد', item: 'حالة دخل', source: { kind: 'family', lookup: 'income' } },
  { id: 'social', title: 'الحالة الاجتماعية', group: 'بيانات الأفراد', item: 'حالة اجتماعية', source: { kind: 'social' } },
  { id: 'edu', title: 'التعليم', group: 'بيانات الأفراد', item: 'حالة تعليمية', source: { kind: 'family', lookup: 'education' } },
  { id: 'work', title: 'العمل', group: 'بيانات الأفراد', item: 'حالة عمل', source: { kind: 'family', lookup: 'work' } },
  { id: 'health', title: 'الحالة الصحية', group: 'بيانات الأفراد', item: 'حالة صحية', source: { kind: 'family', lookup: 'health' } },
  { id: 'inc', title: 'أنواع الدخل', group: 'الدخل والمصروفات', item: 'نوع دخل', source: { kind: 'case', lookup: 'income-types' } },
  { id: 'exp', title: 'أنواع المصروفات', group: 'الدخل والمصروفات', item: 'نوع مصروف', source: { kind: 'case', lookup: 'expense-types' } },
  { id: 'tree', title: 'شجرة الاحتياجات', group: 'الاحتياجات', item: 'بند', source: { kind: 'tree' } },
  { id: 'doc', title: 'أنواع المستندات', group: 'الاحتياجات', item: 'نوع مستند', source: { kind: 'case', lookup: 'document-types' } },
];

export function sectionById(id: string | null): SettingsSection {
  return SETTINGS_SECTIONS.find((s) => s.id === id) ?? SETTINGS_SECTIONS[0];
}
