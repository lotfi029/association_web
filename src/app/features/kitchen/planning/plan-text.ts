import { number as formatNumber } from '@core/format/format';
import type { KpiItem } from '@ui/kpi-row/kpi-row';
import { formatDateOnly } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import type {
  MealPlanFigures,
  PlanHistoryItem,
  SeasonPlanTotals,
} from '@data/kitchen/models/kv2.model';

/** KW2: the API's percent (`actual ÷ planned × 100`), one decimal at most; «—» when null. */
export function percent(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${formatNumber(Math.round(value * 10) / 10)}%`;
}

/** A count that may be null («—», never 0). */
export function count(value: number | null | undefined): string {
  return formatNumber(value);
}

/** The meal-plan history actions (`SeasonMealPlanHistory.Action`, `MealPlans.ActionAdded/AutoAdded`, `TargetChanged`). The
 * operational-plan history sends `Status` (a status change or an edit note). */
const ACTION_AR: Readonly<Record<string, string>> = {
  Added: 'أُضيفت الخطة',
  AutoAdded: 'أُنشئت تلقائيًا',
  TargetChanged: 'تغيّر المستهدف',
  Status: 'تغيّرت الحالة',
};

export function historyAction(item: PlanHistoryItem): string {
  if (item.action === 'Status') {
    if (!item.fromStatus) return `أُنشئت (${enumLabel('kitchenPlanStatus', item.toStatus)})`;
    if (item.fromStatus === item.toStatus) return 'تعديل';
    return `${enumLabel('kitchenPlanStatus', item.fromStatus)} ← ${enumLabel('kitchenPlanStatus', item.toStatus)}`;
  }
  return ACTION_AR[item.action] ?? 'إجراء';
}

/** The server note made readable: the missed-reason enum name it embeds («سبب الفائت: StaffShortage») becomes its Arabic
 * word, and an ISO date in an edit note («2026-12-01») becomes dd/mm/yyyy. */
export function historyNote(note: string | null | undefined): string | null {
  if (!note) return null;
  return note
    .replace(/\b([A-Z][A-Za-z]+)\b/g, (word) => {
      const ar = enumLabel('kitchenMissedReason', word);
      return ar === '—' ? word : ar;
    })
    .replace(/\b(\d{4}-\d{2}-\d{2})\b/g, (iso) => formatDateOnly(iso));
}

/** §8.2 / the season totals as KPI cards (figures straight from the API). */
export function totalsKpis(t: SeasonPlanTotals | MealPlanFigures): readonly KpiItem[] {
  const planned = 'plannedTotal' in t ? t.plannedTotal : 0;
  return [
    { key: 'target', label: 'المستهدف', value: count(t.target) },
    { key: 'planned', label: 'المخطط', value: count(planned) },
    { key: 'actual', label: 'الفعلي', value: count(t.actual), tone: 'accent' },
    { key: 'unplanned', label: 'منه غير مخطط', value: count(t.unplanned) },
    { key: 'open', label: 'المفتوح', value: count(t.open) },
    { key: 'missed', label: 'الفائت', value: count(t.missed), tone: t.missed > 0 ? 'warn' : null },
    {
      key: 'committed',
      label: 'الملتزم به',
      value: count(t.committed),
      detail: 'الفعلي + المفتوح',
    },
  ];
}
