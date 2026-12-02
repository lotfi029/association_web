import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import type { ProductionRunSummary } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { safeHttpResource } from '@util/safe-resource';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { LineNamesStore } from '@data/kitchen/line-names.store';

/** KW4 (BRD §11, PR-8): one confirmed run (`/kitchen/runs/:id`) - its lines (planned / consumed / wasted / rate), cost
 * («—» without `Kitchen.Costing.View`), the Inventory issue and waste documents, the batch it made, and its delete. */
@Component({
  selector: 'app-kitchen-production-run-page',
  imports: [RouterLink, AmsButton, AmsCard, AmsDate, KitchenDeleteDialog],
  template: `
    @if (!recordId()) {
    <nav class="crumbs" aria-label="مسار التنقل">
      <a routerLink="/kitchen/production" [queryParams]="{ tab: 'lines', part: 'runs' }">دفعات التشغيل</a>
      <span>/</span>
      <span dir="ltr">{{ run()?.number ?? '' }}</span>
    </nav>
    }
    @if (res.error() && !res.hasValue()) {
      <p class="note note--danger" role="status">{{ loadError() }}</p>
    } @else if (run(); as r) {
      <header class="head" data-testid="run-page">
        <div>
          <h1><span dir="ltr">{{ r.number }}</span></h1>
          <p>
            البند <a [routerLink]="['/kitchen/lines', r.lineId]">{{ lineNames.label(r.lineId, r.lineNumber) }}</a>
          </p>
        </div>
        <div class="actions">
          @if (canDelete) {
            <ams-button variant="danger" data-testid="run-delete" (click)="del.start()">حذف</ams-button>
          }
        </div>
      </header>
      <ams-card>
        <dl class="deflist">
          <dt>التاريخ</dt>
          <dd><ams-date [value]="r.runDate" /></dd>
          <dt>البداية</dt>
          <dd><ams-date [value]="r.startAtUtc" time /></dd>
          <dt>النهاية</dt>
          <dd><ams-date [value]="r.endAtUtc" time /></dd>
          <dt>الساعات</dt>
          <dd dir="ltr">{{ number(r.hours) }}</dd>
          <dt>الحصص</dt>
          <dd dir="ltr">{{ number(r.servings) }}</dd>
          <dt>التكلفة</dt>
          <dd>{{ money(r.cost) }}</dd>
          <dt>تكلفة الحصة</dt>
          <dd>{{ money(r.costPerServing) }}</dd>
          <dt>تكلفة الهدر</dt>
          <dd>{{ money(r.wasteCost) }}</dd>
          <dt>إذن الصرف</dt>
          <dd dir="ltr">{{ r.siDocumentNumber ?? '—' }}</dd>
          <dt>تسوية الهدر</dt>
          <dd dir="ltr">{{ r.saDocumentNumber ?? '—' }}</dd>
          <dt>دفعة الوجبات</dt>
          <dd>
            @if (r.batchId) {
              <a routerLink="/kitchen/meals" [queryParams]="{ tab: 'batches', open: r.batchId }" dir="ltr">{{ r.batchNumber ?? '—' }}</a>
            } @else {
              —
            }
          </dd>
          @if (r.notes) {
            <dt>ملاحظات</dt>
            <dd>{{ r.notes }}</dd>
          }
        </dl>
      </ams-card>
      <ams-card heading="المواد">
        <div class="scroll">
        <table class="mini">
          <thead>
            <tr><th>الصنف</th><th class="n">مخطط</th><th class="n">مستهلك</th><th class="n">هدر</th><th class="n">من المشترك</th><th class="n">السعر</th><th>سبب الفرق</th></tr>
          </thead>
          <tbody>
            @for (l of r.lines; track l.itemId) {
              <tr>
                <td>{{ l.itemNameAr ?? '—' }}</td>
                <td class="n" dir="ltr">{{ number(l.planned) }}</td>
                <td class="n" dir="ltr">{{ number(l.consumed) }}</td>
                <td class="n" dir="ltr">{{ number(l.wasted) }}</td>
                <td class="n" dir="ltr">{{ number(l.fromShared) }}</td>
                <td class="n">{{ money(l.rate) }}</td>
                <td>{{ l.varianceReason ?? '—' }}</td>
              </tr>
            }
          </tbody>
        </table>
        </div>
      </ams-card>
    } @else {
      <div class="loading">جارٍ التحميل…</div>
    }
    <app-kitchen-delete-dialog #del kind="run" [id]="id()" label="التشغيلة" (deleted)="afterDelete()" />
  `,
  styleUrl: './kitchen-page.scss',
})
export class ProductionRunPage {
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  /** K-R3: set when the record opens in its list's floating window (`app-kitchen-record-window`); else the route's id. */
  readonly recordId = input<string | null>(null);
  /** K-R3: the record left its window (deleted) - the list closes the window and reloads. */
  readonly left = output<void>();
  private readonly routeId = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('id'))), { initialValue: null });
  protected readonly id = computed(() => this.recordId() ?? this.routeId());
  protected readonly res = safeHttpResource<ProductionRunSummary>(() => (this.id() ? `/api/kitchen/production-runs/${this.id()}` : undefined));
  protected readonly run = computed(() => (this.res.hasValue() ? (this.res.value() ?? null) : null));
  protected readonly lineNames = inject(LineNamesStore);
  private readonly resolveName = effect(() => this.lineNames.resolve([this.run()?.lineId]));
  protected readonly loadError = computed(() => {
    const e = this.res.error();
    return e instanceof HttpErrorResponse && e.status === 404 ? 'التشغيلة غير موجودة أو خارج صلاحياتك.' : 'تعذّر تحميل التشغيلة.';
  });
  protected readonly canDelete = KitchenDeleteDialog.allowed(this.permissions, 'run');
  protected readonly number = number;
  protected readonly money = money;

  protected afterDelete(): void {
    if (this.recordId()) {
      this.left.emit();
      return;
    }
    void this.router.navigate(['/kitchen/production'], { queryParams: { tab: 'lines', part: 'runs' } });
  }
}
