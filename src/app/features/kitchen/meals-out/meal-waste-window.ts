import { Component, computed, inject, input, output, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatInstantCairo } from '@core/date/date';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { injectDocumentsExport } from '@data/exports/documents-export';
import type { MealBatchSummary, MealWasteSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsLoading } from '@ui/load-state/load-state';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { enumLabel } from '@util/enum-labels';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { mayOpenBatches, mayOpenHandOuts } from '../shared/kitchen-doors';
import { WASTE_SOURCE_LABELS, wasteSource } from './meal-batch';

/**
 * One waste record in its side window (association_docs#99): what was wasted, why, and where the record came from. The API has
 * no read of one record, so the list hands its row over, and there is no page of its own.
 */
@Component({
  selector: 'app-meal-waste-window',
  imports: [AmsButton, AmsDrawer, AmsLoading, KitchenDeleteDialog, RouterLink, AmsMenuButton],
  template: `
    <ams-drawer sizeKey="meal-waste" [open]="!!wasteId()" [title]="title()" [band]="true" [tallOnPhone]="true" (closed)="closed.emit()">
      @if (waste(); as w) {
        <div amsDrawerSub class="head"><bdi dir="ltr">{{ w.number }}</bdi></div>
      }
      <div class="record" data-testid="meal-waste-window">
        @if (waste(); as w) {
          <dl class="facts">
            <dt>الحصص</dt>
            <dd>{{ number(w.quantity) }}</dd>
            <dt>السبب</dt>
            <dd>{{ enumLabel('mealWasteReason', w.reason) }}</dd>
            <dt>المصدر</dt>
            <dd>
              @if (w.sourceDistributionId && canOpenHandOut()) {
                <a [routerLink]="['/kitchen/meal-distributions', w.sourceDistributionId]">{{ source() }}</a>
              } @else {
                {{ source() }}
              }
            </dd>
            <dt>الدفعة</dt>
            <dd>
              @if (canOpenBatch()) {
                <a routerLink="/kitchen/meals" [queryParams]="{ tab: 'batches', open: w.mealBatchId }"><bdi dir="ltr">{{ w.batchNumber ?? '—' }}</bdi></a>
              } @else {
                <bdi dir="ltr">{{ w.batchNumber ?? '—' }}</bdi>
              }
            </dd>
            @if (w.lineId && canOpenLine()) {
              <dt>من بند</dt>
              <dd>
                <a [routerLink]="['/kitchen/lines', w.lineId]">{{ batch()?.lineNameAr || 'فتح البند' }}</a>
              </dd>
            }
            <dt>سجّله</dt>
            <dd>{{ by() }}</dd>
            <dt>التاريخ</dt>
            <dd>{{ formatInstantCairo(w.createdAtUtc) }}</dd>
            @if (w.notes) {
              <dt>ملاحظات</dt>
              <dd>{{ w.notes }}</dd>
            }
          </dl>
        } @else if (loading()) {
          <ams-loading />
        } @else {
          <p class="note">هذا الهدر غير موجود.</p>
        }
      </div>
      @if (waste(); as w) {
        <div amsDrawerFoot class="foot">
          <ams-menu-button label="تصدير" icon="download" variant="secondary" testId="kmx-export-one" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run([w.id], $event)" />
          @if (canDelete) {
            <span class="last"><ams-button variant="danger" (click)="deleteDialog().start()" data-testid="kmx-delete">حذف</ams-button></span>
          }
        </div>
      }
    </ams-drawer>
    <app-kitchen-delete-dialog kind="waste" label="الهدر" [id]="wasteId()" (deleted)="deleted.emit()" />
  `,
  styleUrl: '../shared/kitchen-records.scss',
})
export class MealWasteWindow {
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);

  /** EXP-K: this record as one file. */
  protected readonly exporting = injectDocumentsExport('meal-waste', true);

  readonly wasteId = input<string | null>(null);
  readonly waste = input<MealWasteSummary | null>(null);
  /** The batch it was taken from, when the caller may see the batches. */
  readonly batch = input<MealBatchSummary | null>(null);
  readonly loading = input(false);
  readonly closed = output<void>();
  readonly deleted = output<void>();

  protected readonly enumLabel = enumLabel;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly number = number;
  protected readonly canOpenHandOut = computed(() => mayOpenHandOuts((p) => this.permissions.has(p)));
  protected readonly canOpenBatch = computed(() => mayOpenBatches((p) => this.permissions.has(p)));
  protected readonly canOpenLine = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly canDelete = KitchenDeleteDialog.allowed(this.permissions, 'waste');
  protected readonly deleteDialog = viewChild.required(KitchenDeleteDialog);

  protected readonly title = computed(() => {
    const meal = this.batch()?.mealNameAr;
    return meal ? `هدر: ${meal}` : 'هدر وجبات';
  });
  protected readonly source = computed(() => {
    const w = this.waste();
    return w ? WASTE_SOURCE_LABELS[wasteSource(w)] : '';
  });
  /** The list asks for the names; the expiry job has no employee. */
  protected readonly by = computed(() => {
    const id = this.waste()?.employeeId;
    return id ? (this.reference.employeeNames().get(id)?.fullNameAr ?? '—') : 'النظام';
  });
}
