import { HttpErrorResponse } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DestroyRef, effect, inject, input, linkedSignal, output, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { formatInstantCairo } from '@core/date/date';
import { RequestKey } from '@core/errors/request-key';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import type { MealBatchSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsUseBy } from '@ui/use-by/use-by';
import { safeRxResource } from '@util/safe-resource';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { mayHandOut, mayWaste } from '../shared/kitchen-doors';
import { kitchenPill } from '../shared/kitchen-pill';
import { KitchenMealMove, type MealMoveWay } from '../shared/meal-move';
import { canBeHandedOut, handOutQuery, wasteQuery } from './meal-batch';

/**
 * One batch of ready meals (association_docs#99), the same content in its side window (`?open=<id>`) and, `inPage`, on its own
 * page. «صرف» and «هدر» open their forms with this batch chosen; «نقل إلى مخزن» and «إرجاع للمطبخ» are a section inside the
 * window (`meal-move.ts`), with its own buttons. Only deleting opens a window on top.
 */
@Component({
  selector: 'app-meal-batch-window',
  imports: [AmsButton, AmsDrawer, AmsKpiRow, AmsLoadError, AmsLoading, AmsMenuButton, AmsPill, AmsRecordTop, AmsUseBy, KitchenDeleteDialog, KitchenMealMove, NgTemplateOutlet, RouterLink],
  template: `
    <ng-template #status let-b>
      <ams-pill [variant]="pill(b.status).variant">{{ pill(b.status).label }}</ams-pill>
    </ng-template>
    <ng-template #mainAction let-b>
      @if (!move() && canHandOut() && ready(b)) {
        <ams-button variant="primary" (click)="go(handOutQuery(b))" data-testid="kmb-give">صرف</ams-button>
      }
    </ng-template>
    <ng-template #otherActions let-b>
      @if (!move()) {
        @if (b.remaining > 0 && canWaste()) {
          <ams-button variant="secondary" (click)="go(wasteQuery(b))" data-testid="kmb-waste">هدر</ams-button>
        }
        @if (canMove() && ready(b)) {
          <ams-button variant="secondary" (click)="openMove('out')" data-testid="kmb-move-out">نقل إلى مخزن</ams-button>
        }
        @if (canMove() && b.inWarehouse > 0) {
          <ams-button variant="secondary" (click)="openMove('back')" data-testid="kmb-move-back">إرجاع للمطبخ</ams-button>
        }
        <ams-menu-button label="تصدير" icon="download" variant="secondary" testId="kmb-export-one" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run([b.id], $event)" />
        @if (canDelete) {
          <span class="last"><ams-button variant="danger" (click)="deleteDialog().start()" data-testid="kmb-delete">حذف</ams-button></span>
        }
      }
    </ng-template>

    @if (inPage()) {
      <ams-record-top [heading]="b() ? title() : ''" backLabel="الوجبات الجاهزة" backLink="/kitchen/meals" [backQuery]="{ tab: 'batches' }">
        @if (b(); as b) {
          <ng-container recordStatus [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: b }" />
        }
        @if (b(); as b) {
          <bdi recordMeta dir="ltr">{{ b.number }}</bdi>
        }
        @if (b(); as b) {
          <ng-container recordMain [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: b }" />
        }
        @if (b(); as b) {
          <ng-container recordActions [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: b }" />
        }
      </ams-record-top>
    }

    <ams-drawer sizeKey="meal-batch" [open]="!!batchId()" [title]="title()" [band]="true" [tallOnPhone]="true" [pageLink]="pageLink()" (closed)="closed.emit()">
      @if (b(); as b) {
        <div amsDrawerSub class="head">
          <ng-container [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: b }" />
          <bdi dir="ltr">{{ b.number }}</bdi>
        </div>
      }
      <div class="record" data-testid="meal-batch-window">
        @if (b(); as b) {
          @if (move(); as m) {
            <app-kitchen-meal-move
              data-testid="meal-batch-move"
              testId="kmb-move"
              [lineId]="b.lineId"
              [way]="m"
              [once]="moveOnce"
              [batches]="lineBatches()"
              [servings]="m === 'out' ? b.remaining : b.inWarehouse"
              [answered]="moveAnswered"
              (closed)="move.set(null)"
            />
          }

          <ams-kpi-row label="حصص الدفعة" [items]="figures()" />

          <dl class="facts" data-testid="meal-batch-facts">
            <dt>الصلاحية</dt>
            <dd>
              @if (b.status !== 'Depleted') {
                <ams-use-by [useBy]="b.useByUtc" />
              }
              {{ formatInstantCairo(b.useByUtc) }}
            </dd>
            <dt>وقت الإنتاج</dt>
            <dd>{{ formatInstantCairo(b.producedAtUtc) }}</dd>
            <dt>من بند</dt>
            <dd>
              @if (canOpenLine()) {
                <a [routerLink]="['/kitchen/lines', b.lineId]"><ng-container [ngTemplateOutlet]="line" [ngTemplateOutletContext]="{ $implicit: b }" /></a>
              } @else {
                <ng-container [ngTemplateOutlet]="line" [ngTemplateOutletContext]="{ $implicit: b }" />
              }
            </dd>
            @if (b.sponsorSupplierId; as sponsor) {
              <dt>الكفيل</dt>
              <dd>{{ sponsorName(sponsor) }}</dd>
            }
            <dt>تكلفة الحصة</dt>
            <dd>{{ money(b.unitCost) }}</dd>
            <!-- The two parts of the cost, only where the API sends them. -->
            @if (b.materialsUnitCost !== null) {
              <dt>منها مواد</dt>
              <dd>{{ money(b.materialsUnitCost) }}</dd>
            }
            @if (b.otherUnitCost !== null) {
              <dt>منها تكاليف أخرى</dt>
              <dd>{{ money(b.otherUnitCost) }}</dd>
            }
          </dl>
        } @else if (detail.isLoading()) {
          <ams-loading />
        } @else if (notFound()) {
          <p class="note">هذه الدفعة غير موجودة.</p>
        } @else if (detail.error()) {
          <ams-load-error message="تعذّر تحميل الدفعة." (retried)="detail.reload()" />
        }
      </div>
      @if (!inPage() && !move() && b(); as b) {
        <div amsDrawerFoot class="foot">
          <ng-container [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: b }" />
          <ng-container [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: b }" />
        </div>
      }
    </ams-drawer>
    <ng-template #line let-b>
      @if (b.lineNameAr) {
        {{ b.lineNameAr }}
      } @else {
        <bdi dir="ltr">{{ b.lineNumber ?? '—' }}</bdi>
      }
    </ng-template>

    <app-kitchen-delete-dialog kind="batch" label="دفعة الوجبات" [id]="batchId()" (deleted)="deleted.emit()" />
  `,
  styleUrl: '../shared/kitchen-records.scss',
})
export class MealBatchWindow {
  private readonly api = inject(KitchenMealsOutApiService);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly destroyed = inject(DestroyRef);

  /** EXP-K: this record as one file. */
  protected readonly exporting = injectDocumentsExport('meal-batches', true);

  readonly batchId = input<string | null>(null);
  /** Rendered on the batch's own page (inside `amsDrawerPage`). */
  readonly inPage = input(false);
  readonly closed = output<void>();
  /** Servings were moved: the list reads itself again. */
  readonly changed = output<void>();
  readonly deleted = output<void>();

  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly money = money;
  protected readonly number = number;
  protected readonly ready = canBeHandedOut;
  protected readonly handOutQuery = handOutQuery;
  protected readonly wasteQuery = wasteQuery;
  protected readonly canHandOut = computed(() => mayHandOut((p) => this.permissions.has(p)));
  protected readonly canWaste = computed(() => mayWaste((p) => this.permissions.has(p)));
  /** Both moves are the API's `MealDistributions.Confirm`. */
  protected readonly canMove = computed(() => this.permissions.has(KitchenPermissions.MealDistributions.Confirm));
  protected readonly canOpenLine = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly canDelete = KitchenDeleteDialog.allowed(this.permissions, 'batch');
  protected readonly deleteDialog = viewChild.required(KitchenDeleteDialog);

  protected readonly detail = safeRxResource({
    params: () => this.batchId() ?? undefined,
    stream: ({ params }) => this.api.batch(params),
  });
  protected readonly b = computed(() => (this.detail.hasValue() ? this.detail.value() : null));
  protected readonly notFound = computed(() => {
    const e = this.detail.error();
    return e instanceof HttpErrorResponse && (e.status === 404 || e.status === 400);
  });
  protected readonly title = computed(() => this.b()?.mealNameAr ?? 'دفعة وجبات');
  protected readonly pageLink = computed(() => (this.inPage() || !this.batchId() ? null : `/kitchen/meal-batches/${this.batchId()}`));
  protected readonly figures = computed<readonly KpiItem[]>(() => {
    const b = this.b();
    if (!b) return [];
    return [
      { key: 'remaining', label: 'بقي', value: number(b.remaining), tone: 'accent' },
      { key: 'distributed', label: 'صُرف', value: number(b.distributed) },
      { key: 'wasted', label: 'هُدر', value: number(b.wasted) },
      ...(b.inWarehouse > 0 ? [{ key: 'warehouse', label: 'في المخازن', value: number(b.inWarehouse) }] : []),
      { key: 'produced', label: 'أُنتج', value: number(b.produced) },
    ];
  });

  constructor() {
    effect(() => {
      const sponsor = this.b()?.sponsorSupplierId;
      if (sponsor) this.reference.resolveSuppliers([sponsor]);
    });
  }

  protected pill(status: string) {
    return kitchenPill('mealBatchStatus', status);
  }

  protected sponsorName(id: string): string {
    return this.reference.suppliers().get(id)?.nameAr ?? '—';
  }

  protected go(queryParams: Record<string, string>): void {
    void this.router.navigate(['/kitchen/meals'], { queryParams });
  }

  // ─── «نقل إلى مخزن» / «إرجاع للمطبخ» ─────────────────────────────────────────────────────────────────────────────────
  /** The way asked for; another batch has none open. */
  protected readonly move = linkedSignal<string | null, MealMoveWay | null>({ source: this.batchId, computation: () => null });
  protected readonly moveOnce = new RequestKey();
  /** Each move opened has a one-time number of its own. */
  protected openMove(way: MealMoveWay): void {
    this.moveOnce.renew();
    this.move.set(way);
  }
  private readonly lineBatchesRead = safeRxResource({
    params: () => (this.move() ? this.b()?.lineId : undefined),
    stream: ({ params }) => this.api.batches({ lineId: params }),
  });
  /** The batches a move may take from (or give back to); this one alone until the line's are read. */
  protected readonly lineBatches = computed<readonly MealBatchSummary[]>(() => {
    const own = this.b();
    return this.lineBatchesRead.hasValue() ? this.lineBatchesRead.value() : own ? [own] : [];
  });
  protected readonly moveAnswered = (): void => {
    if (this.destroyed.destroyed) return;
    this.detail.reload();
    this.changed.emit();
  };
}
