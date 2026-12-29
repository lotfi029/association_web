// PROTOTYPE - throwaway (branch prototype/sponsors-page), never merged. Invented sponsors, in memory; the shape is the server's own
// (`GET /api/spn/sponsors`, and the reads the sponsor's page already makes), so no layout shows a figure the server does not send.
import { computed, signal } from '@angular/core';
import type { SponsorListItem } from '@data/sponsors/sponsors-api.service';
import { addDays, addMonths, todayCairo } from '@util/date';

/** «?money=0»: a person without `Beneficiaries.Sponsorships.View` - the server sends every amount null. */
export const seesMoney = signal(true);
/** What a button would do: the prototype saves nothing. */
export const said = signal<string | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
export function wouldDo(what: string): void {
  said.set(`نموذج للعرض: ${what}`);
  clearTimeout(timer);
  timer = setTimeout(() => said.set(null), 3500);
}

export interface SponsorshipRow {
  readonly number: string;
  readonly nameAr: string;
  readonly monthly: number | null;
  readonly families: number;
}
export interface PaymentRow {
  readonly date: string;
  readonly amount: number | null;
  readonly forAr: string;
}

// name, kind, contact, monthly, paid this month, late from earlier months, advance, days since the last payment, active, kitchen
type Seed = readonly [string, SponsorListItem['supplierType'], string | null, number, number, number, number, number | null, boolean, boolean];
const SEEDS: readonly Seed[] = [
  ['مؤسسة نور الخير للتنمية', 'DonorOrganisation', 'هالة عبد المنعم', 18000, 0, 36000, 0, 94, true, true],
  ['أحمد محمود السيد', 'DonorIndividual', null, 1500, 0, 3000, 0, 81, true, false],
  ['شركة الدلتا للأغذية', 'DonorOrganisation', 'كريم فؤاد', 12000, 4000, 8000, 0, 12, true, true],
  ['منى إبراهيم حسن', 'DonorIndividual', null, 800, 0, 800, 0, 47, true, false],
  ['عائلة الحاج عبد الرحمن الشرقاوي', 'Other', 'سامي الشرقاوي', 5000, 0, 2500, 0, 52, true, false],
  ['طارق عبد العزيز', 'DonorIndividual', null, 1200, 0, 0, 0, 33, true, false],
  ['جمعية رسالة المحبة', 'DonorOrganisation', 'نجلاء رمزي', 9000, 3000, 0, 0, 6, true, false],
  ['سعاد مصطفى كامل', 'DonorIndividual', null, 600, 0, 0, 0, 30, true, false],
  ['مديرية التضامن الاجتماعي', 'Government', 'أشرف عطية', 25000, 0, 0, 0, 36, true, false],
  ['خالد يوسف رشاد', 'DonorIndividual', null, 2000, 0, 0, 0, 28, true, false],
  ['ليلى فاروق', 'DonorIndividual', null, 750, 0, 0, 0, 31, true, false],
  ['بنك الطعام المحلي', 'DonorOrganisation', 'محمد سمير', 15000, 15000, 0, 5000, 4, true, true],
  ['هشام عادل', 'DonorIndividual', null, 1000, 1000, 0, 0, 9, true, false],
  ['نادية عبد الحميد', 'DonorIndividual', null, 500, 500, 0, 1500, 2, true, false],
  ['مجموعة النيل الهندسية', 'DonorOrganisation', 'عمرو الجندي', 7000, 7000, 0, 0, 11, true, false],
  ['ياسر فتحي', 'DonorIndividual', null, 900, 900, 0, 0, 5, true, false],
  ['دعاء صلاح الدين', 'DonorIndividual', null, 1100, 1100, 0, 0, 14, true, false],
  ['شريف كمال', 'DonorIndividual', null, 0, 0, 0, 0, 160, true, false],
  ['مطعم ليالي الشام', 'DonorOrganisation', 'رامي الحلبي', 0, 0, 0, 0, null, true, true],
  ['فاطمة الزهراء علي', 'DonorIndividual', null, 0, 0, 0, 0, null, true, false],
  ['عماد نصر', 'DonorIndividual', null, 0, 0, 0, 0, 420, false, false],
  ['مكتبة المعرفة', 'DonorOrganisation', 'هدى سليم', 0, 0, 0, 0, 390, false, false],
];

const today = todayCairo();
const ROWS: readonly SponsorListItem[] = SEEDS.map(([nameAr, supplierType, contactPerson, monthly, paid, late, advance, days, isActive, kitchen], i) => ({
  id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
  nameAr,
  supplierType,
  contactPerson,
  phone: i === 7 ? null : `010${String(20000000 + i * 1234567).slice(0, 8)}`,
  email: supplierType === 'DonorOrganisation' ? 'name@example.org' : null,
  isActive,
  createdAtUtc: `${addMonths(today, -14)}T09:00:00Z`,
  activeSponsorships: monthly ? 1 + (i % 3) : 0,
  monthlyCommitment: monthly,
  requiredThisMonth: monthly,
  paidThisMonth: paid,
  remainingThisMonth: monthly - paid,
  lateEarlierMonths: late,
  totalDue: monthly - paid + late,
  advance,
  lastPaymentDate: days === null ? null : addDays(today, -days),
  isLate: late > 0,
  sponsorsKitchen: kitchen,
}));

const HIDDEN = { activeSponsorships: null, monthlyCommitment: null, requiredThisMonth: null, paidThisMonth: null, remainingThisMonth: null, lateEarlierMonths: null, totalDue: null, advance: null, lastPaymentDate: null, isLate: null };
/** Every sponsor, the one who owes most first (the server's own order). */
export const sponsors = computed<readonly SponsorListItem[]>(() =>
  [...ROWS].sort((a, b) => (b.totalDue ?? 0) - (a.totalDue ?? 0) || Number(b.isActive) - Number(a.isActive)).map((r) => (seesMoney() ? r : { ...r, ...HIDDEN })),
);

const PROGRAMS = ['كفالة أسر شهرية', 'كرتونة مواد غذائية', 'مصروفات دراسية', 'علاج شهري'];
/** The sponsor's page reads these today, one read each. */
export function sponsorshipsOf(s: SponsorListItem): readonly SponsorshipRow[] {
  const n = ROWS.findIndex((r) => r.id === s.id);
  const count = ROWS[n]?.activeSponsorships ?? 0;
  const monthly = ROWS[n]?.monthlyCommitment ?? 0;
  return Array.from({ length: count }, (_, i) => ({
    number: `SPN_${String(n * 3 + i + 1).padStart(6, '0')}`,
    nameAr: PROGRAMS[(n + i) % PROGRAMS.length],
    monthly: seesMoney() ? (i === 0 ? monthly - Math.floor(monthly / count / 50) * 50 * (count - 1) : Math.floor(monthly / count / 50) * 50) : null,
    families: 1 + ((n * 2 + i) % 9),
  }));
}
export function paymentsOf(s: SponsorListItem): readonly PaymentRow[] {
  const row = ROWS.find((r) => r.id === s.id);
  if (!row?.lastPaymentDate) return [];
  const amount = row.paidThisMonth || row.monthlyCommitment || 1000;
  return [0, 1, 2, 3].map((i) => ({ date: addMonths(row.lastPaymentDate as string, -i), amount: seesMoney() ? amount : null, forAr: PROGRAMS[(ROWS.indexOf(row) + i) % 2] }));
}
