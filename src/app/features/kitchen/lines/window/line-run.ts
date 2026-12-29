import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsTableCards } from '@ui/table/table-cards';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { safeRxResource } from '@util/safe-resource';
import { KitchenDeleteDialog } from '../../shared/kitchen-delete-dialog';
import { LineStore } from './line-store';

/** One confirmed run inside its line: its times and documents, the batch it made, its materials, and its delete. */
@Component({
  selector: 'app-kitchen-line-run',
  imports: [AmsButton, AmsCard, AmsLoadError, AmsLoading, AmsTableCards, KitchenDeleteDialog, RouterLink],
  template: `
    @if (res.error()) {
      <ams-load-error message="تعذّر تحميل التشغيلة." [compact]="true" (retried)="res.reload()" />
    } @else if (res.value(); as r) {
      <ams-card [heading]="'التشغيلة ' + r.number" data-testid="line-run">
        <dl class="deflist">
          <dt>الساعات</dt>
          <dd>{{ number(r.hours) }}</dd>
          @if (store.seesCost()) {
            <dt>تكلفة الحصة</dt>
            <dd>{{ money(r.costPerServing) }}</dd>
          }
          <dt>إذن الصرف</dt>
          <dd><span dir="ltr">{{ r.siDocumentNumber ?? '—' }}</span></dd>
          <dt>تسوية الهدر</dt>
          <dd><span dir="ltr">{{ r.saDocumentNumber ?? '—' }}</span></dd>
          <dt>دفعة الوجبات</dt>
          <dd>
            @if (r.batchId && store.canOpenBatches()) {
              <a routerLink="/kitchen/meals" [queryParams]="{ tab: 'batches', open: r.batchId }" dir="ltr">{{ r.batchNumber ?? '—' }}</a>
            } @else {
              <bdi dir="ltr">{{ r.batchNumber ?? '—' }}</bdi>
            }
          </dd>
          @if (r.notes) {
            <dt>ملاحظات</dt>
            <dd class="notes-text">{{ r.notes }}</dd>
          }
        </dl>
        <div class="scroll">
          <table amsCards class="mini">
            <thead>
              <tr>
                <th>الصنف</th><th class="n">مخطط</th><th class="n">مستهلك</th><th class="n">هدر</th><th class="n">من المشترك</th>
                @if (store.seesCost()) { <th class="n">السعر</th> }
                <th>سبب الفرق</th>
              </tr>
            </thead>
            <tbody>
              @for (l of r.lines; track l.itemId) {
                <tr>
                  <td>{{ l.itemNameAr ?? '—' }}</td>
                  <td class="n" dir="ltr">{{ number(l.planned) }}</td>
                  <td class="n" dir="ltr">{{ number(l.consumed) }}</td>
                  <td class="n" dir="ltr">{{ number(l.wasted) }}</td>
                  <td class="n" dir="ltr">{{ number(l.fromShared) }}</td>
                  @if (store.seesCost()) { <td class="n">{{ money(l.rate) }}</td> }
                  <td>{{ l.varianceReason ?? '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (canDelete) {
          <p class="end no-print"><ams-button variant="danger" data-testid="run-delete" (click)="del.start()">حذف التشغيلة</ams-button></p>
        }
      </ams-card>
    } @else {
      <ams-loading [compact]="true" />
    }
    <app-kitchen-delete-dialog #del kind="run" [id]="runId()" label="التشغيلة" (deleted)="deleted()" />
  `,
  styleUrl: '../kitchen-page.scss',
  styles: `.end { margin: var(--s3) 0 0; }`,
})
export class LineRun {
  protected readonly store = inject(LineStore);
  private readonly api = inject(KitchenRunsApiService);
  protected readonly number = number;
  protected readonly money = money;

  readonly runId = input.required<string>();
  protected readonly res = safeRxResource({
    params: () => this.runId(),
    stream: ({ params }) => this.api.run(params),
  });
  protected readonly canDelete = KitchenDeleteDialog.allowed(inject(PermissionService), 'run');

  protected deleted(): void {
    this.store.run.set(null);
    this.store.reload();
  }
}
