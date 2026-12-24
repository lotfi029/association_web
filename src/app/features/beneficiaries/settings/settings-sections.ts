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
  /** The singular in the edit window's title («تعديل محافظة»). */
  readonly item: string;
  /** The create button, and the title of the window it opens («محافظة جديدة»). */
  readonly create: string;
}

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: 'gov', title: 'المحافظات', group: 'العنوان الموحّد', item: 'محافظة', create: 'محافظة جديدة', source: { kind: 'case', lookup: 'governorates' } },
  { id: 'centers', title: 'المراكز والأقسام', group: 'العنوان الموحّد', item: 'مركز / قسم', create: 'مركز أو قسم جديد', source: { kind: 'case', lookup: 'centers' } },
  { id: 'villages', title: 'القرى والشياخات', group: 'العنوان الموحّد', item: 'قرية / شياخة', create: 'قرية أو شياخة جديدة', source: { kind: 'case', lookup: 'villages' } },
  { id: 'ct', title: 'أنواع الحالة', group: 'بيانات المستفيد', item: 'نوع حالة', create: 'نوع حالة جديد', source: { kind: 'caseType' } },
  { id: 'prio', title: 'الأولويات', group: 'بيانات المستفيد', item: 'أولوية', create: 'أولوية جديدة', source: { kind: 'priority' } },
  { id: 'is', title: 'حالات الدخل', group: 'بيانات المستفيد', item: 'حالة دخل', create: 'حالة دخل جديدة', source: { kind: 'family', lookup: 'income' } },
  { id: 'social', title: 'الحالة الاجتماعية', group: 'بيانات الأفراد', item: 'حالة اجتماعية', create: 'حالة اجتماعية جديدة', source: { kind: 'social' } },
  { id: 'edu', title: 'التعليم', group: 'بيانات الأفراد', item: 'حالة تعليمية', create: 'حالة تعليمية جديدة', source: { kind: 'family', lookup: 'education' } },
  { id: 'work', title: 'العمل', group: 'بيانات الأفراد', item: 'حالة عمل', create: 'حالة عمل جديدة', source: { kind: 'family', lookup: 'work' } },
  { id: 'health', title: 'الحالة الصحية', group: 'بيانات الأفراد', item: 'حالة صحية', create: 'حالة صحية جديدة', source: { kind: 'family', lookup: 'health' } },
  { id: 'inc', title: 'أنواع الدخل', group: 'الدخل والمصروفات', item: 'نوع دخل', create: 'نوع دخل جديد', source: { kind: 'case', lookup: 'income-types' } },
  { id: 'exp', title: 'أنواع المصروفات', group: 'الدخل والمصروفات', item: 'نوع مصروف', create: 'نوع مصروف جديد', source: { kind: 'case', lookup: 'expense-types' } },
  { id: 'tree', title: 'شجرة الاحتياجات', group: 'الاحتياجات', item: 'بند', create: 'جذر جديد', source: { kind: 'tree' } },
  { id: 'doc', title: 'أنواع المستندات', group: 'الاحتياجات', item: 'نوع مستند', create: 'نوع مستند جديد', source: { kind: 'case', lookup: 'document-types' } },
];

export function sectionById(id: string | null): SettingsSection {
  return SETTINGS_SECTIONS.find((s) => s.id === id) ?? SETTINGS_SECTIONS[0];
}
