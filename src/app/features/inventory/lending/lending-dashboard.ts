import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateOnly } from '@util/date';
import type { LendingDashboard, LendingDashboardRow } from '@data/inventory/models/lending.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsKpiRow, KpiItem } from '@ui/kpi-row/kpi-row';
import { safeHttpResource } from '@util/safe-resource';

/** LR RP1 «لوحة الإعارة» (plan §9): KPIs + overdue / due-soon / open-for-long lists with the receiver's phone (D10). */
@Component({
  selector: 'app-lending-dashboard',
  imports: [AmsCard, AmsContactLinks, AmsEmpty, AmsKpiRow, RouterLink],
  templateUrl: './lending-dashboard.html',
  styleUrl: './lending.scss',
})
export class LendingDashboardTab {
  private readonly scope = inject(ScopeStore);
  protected readonly formatDate = formatDateOnly;
  protected readonly data = safeHttpResource<LendingDashboard>(() => {
    const warehouseId = this.scope.selectedWarehouseId();
    return { url: '/api/inventory/lendings/dashboard', params: (warehouseId ? { warehouseId } : {}) as Record<string, string> };
  });

  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const d = this.data.value();
    if (!d) return [];
    return [
      { key: 'available', label: 'وحدات متاحة', value: String(d.available) },
      { key: 'onLoan', label: 'معارة', value: String(d.onLoan), tone: 'accent' },
      { key: 'openEnded', label: 'منها مفتوحة', value: String(d.openEnded) },
      { key: 'overdue', label: 'متأخرة', value: String(d.overdue), tone: d.overdue > 0 ? 'danger' : null },
      { key: 'dueSoon', label: 'قرب الموعد', value: String(d.dueSoon), tone: d.dueSoon > 0 ? 'warn' : null },
      { key: 'maintenance', label: 'في الصيانة', value: String(d.underMaintenance) },
      { key: 'retire', label: 'طلبات تكهين معلقة', value: String(d.pendingRetirementRequests), tone: d.pendingRetirementRequests > 0 ? 'warn' : null },
    ];
  });

  protected readonly lists = computed<readonly { key: string; title: string; rows: readonly LendingDashboardRow[] }[]>(() => {
    const d = this.data.value();
    return d
      ? [
          { key: 'overdue', title: 'متأخرة', rows: d.overdueList },
          { key: 'dueSoon', title: 'قرب الموعد', rows: d.dueSoonList },
          { key: 'follow', title: 'مفتوحة منذ مدة طويلة', rows: d.openFollowUpList },
        ]
      : [];
  });
}
