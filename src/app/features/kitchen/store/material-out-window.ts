import { Component, computed, ElementRef, inject, input, linkedSignal, output, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatInstantCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { LineNamesStore } from '@data/kitchen/line-names.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsLoading } from '@ui/load-state/load-state';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPill } from '@ui/pill/pill';
import { AmsTableCards } from '@ui/table/table-cards';
import { countAr } from '@util/date';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { kitchenPill } from '../shared/kitchen-pill';
import { itemsText, OUT_KIND_LABELS, type OutRow } from './material-out';

/**
 * One return or write-off in its side window (association_docs#98). The API reads a return only in its list, so the list hands
 * its row over, sends the steps, and there is no page of its own. A draft write-off is confirmed or cancelled here; a return is
 * done the moment it is saved. «تأكيد الإتلاف» says what will leave the store, then the same button takes one confirmation, in
 * place. Only cancelling and deleting open a window on top.
 */
@Component({
  selector: 'app-material-out-window',
  imports: [AmsMenuButton, AmsTableCards, AmsButton, AmsConfirmDialog, AmsDrawer, AmsLoading, AmsPill, KitchenDeleteDialog, RouterLink],
  template: `
    <ams-drawer sizeKey="material-out" [open]="!!outId()" [title]="title()" [band]="true" [tallOnPhone]="true" (closed)="closed.emit()">
      @if (row(); as r) {
        <div amsDrawerSub class="head">
          <ams-pill [variant]="pill().variant">{{ pill().label }}</ams-pill>
          <bdi dir="ltr">{{ r.number }}</bdi>
        </div>
      }
      <div class="record" data-testid="material-out-window">
        @if (row(); as r) {
          @if (r.status === 'Draft') {
            <div aria-live="polite">
              @if (asking()) {
                <p class="note note--accent"><strong>راجع ثم أكّد</strong> {{ whatLeaves() }}</p>
              } @else {
                <p class="note note--accent">مسودة. لا يُخصم شيء من المخزن قبل التأكيد.</p>
              }
            </div>
          }
          <dl class="facts">
            <dt>النوع</dt>
            <dd>{{ kinds[r.kind] }}</dd>
            @if (r.kind === 'return') {
              <dt>إلى المخزن</dt>
              <dd>{{ warehouse() }}</dd>
            }
            <dt>السبب</dt>
            <dd>{{ r.reason }}</dd>
            <dt>البند</dt>
            <dd>
              @if (!r.lineId) {
                {{ r.kind === 'return' ? 'مرتجع عام' : 'لا يخص بندًا' }}
              } @else if (canOpenLine()) {
                <a [routerLink]="['/kitchen/lines', r.lineId]">{{ lineNames.label(r.lineId, r.lineNumber) }}</a>
              } @else {
                <bdi>{{ lineNames.label(r.lineId, r.lineNumber) }}</bdi>
              }
            </dd>
            <dt>{{ r.kind === 'return' ? 'التحويل' : 'مستند التسوية' }}</dt>
            <dd><bdi dir="ltr">{{ r.documentNumber ?? '—' }}</bdi></dd>
            <dt>أُكّد في</dt>
            <dd>{{ formatInstantCairo(r.confirmedAtUtc) }}</dd>
            @if (r.notes) {
              <dt>ملاحظات</dt>
              <dd>{{ r.notes }}</dd>
            }
          </dl>
          <section aria-label="الأصناف">
            <h2 class="section-h">الأصناف</h2>
            <table amsCards class="lines">
              <thead>
                <tr>
                  <th scope="col">الصنف</th>
                  <th scope="col" class="num">الكمية</th>
                  <th scope="col" class="num">القيمة</th>
                </tr>
              </thead>
              <tbody>
                @for (l of r.lines; track l.itemId) {
                  <tr>
                    <th scope="row">{{ l.itemNameAr ?? '—' }}</th>
                    <td class="num">{{ number(l.qty) }}</td>
                    <td class="num">{{ money(l.value) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </section>
        } @else if (loading()) {
          <ams-loading />
        } @else {
          <p class="note">هذا السجل غير موجود.</p>
        }
      </div>
      @if (row(); as r) {
        <div amsDrawerFoot class="foot">
          @if (canConfirm()) {
            <ams-button #main variant="primary" [disabled]="busy()" (click)="press($event)" (keydown.enter)="ignoreHeld($event)" data-testid="material-out-confirm">{{ asking() ? confirmation() : 'تأكيد الإتلاف' }}</ams-button>
          }
          @if (asking()) {
            <ams-button [disabled]="busy()" (click)="takeBack()" data-testid="material-out-back">تراجع</ams-button>
          }
          <!-- With the main button, so on a phone the reason is beside the button that was pressed. -->
          @if (refusal(); as why) {
            <p class="refusal" role="alert">{{ why }}</p>
          }
          @if (canCancel() && !asking()) {
            <ams-button variant="secondary" [disabled]="busy()" (click)="cancelOpen.set(true)" data-testid="material-out-cancel">إلغاء المسودة</ams-button>
          }
          @if (!asking()) {
            <ams-menu-button label="تصدير" icon="download" variant="secondary" testId="material-out-export-one" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run([r.id], $event)" />
          }
          @if (canDelete() && !asking()) {
            <span class="last"><ams-button variant="danger" [disabled]="busy()" (click)="deleteDialog().start()" data-testid="material-out-delete">حذف</ams-button></span>
          }
        </div>
      }
    </ams-drawer>
    <ams-confirm-dialog
      [(open)]="cancelOpen"
      title="إلغاء مسودة الإتلاف"
      description="تُلغى المسودة ولا يتحرك شيء من المخزن."
      confirmLabel="إلغاء المسودة"
      (confirmed)="cancelOpen.set(false); cancelled.emit()"
    />
    <app-kitchen-delete-dialog [kind]="row()?.kind ?? 'writeOff'" [label]="row()?.kind === 'return' ? 'المرتجع' : 'إذن الإتلاف'" [id]="row()?.id ?? null" (deleted)="deleted.emit()" />
  `,
  styleUrl: '../shared/kitchen-records.scss',
})
export class MaterialOutWindow {
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  protected readonly lineNames = inject(LineNamesStore);

  readonly outId = input<string | null>(null);
  readonly row = input<OutRow | null>(null);
  readonly loading = input(false);
  /** A step of this record is being sent, or the list is reading its answer. */
  readonly busy = input(false);
  readonly canConfirm = input(false);
  /** The write-off waits for its one confirmation: the main button gives it. */
  readonly asking = input(false);
  /** Why the last step was refused, in the server's words. */
  readonly refusal = input<string | null>(null);
  readonly closed = output<void>();
  /** The main button was pressed the first time (true), or the question was taken back (false). */
  readonly asked = output<boolean>();
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
  readonly deleted = output<void>();

  /** EXP-K: this record as one file. */
  protected readonly exporting = injectDocumentsExport('material-out', true);

  protected readonly kinds = OUT_KIND_LABELS;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly money = money;
  protected readonly number = number;
  /** Asked about one record: another one in the window takes the question away. */
  protected readonly cancelOpen = linkedSignal({ source: this.outId, computation: () => false });
  protected readonly deleteDialog = viewChild.required(KitchenDeleteDialog);
  protected readonly canOpenLine = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly canCancel = computed(() => this.row()?.kind === 'writeOff' && this.row()?.status === 'Draft' && this.permissions.has(KitchenPermissions.MaterialWriteOffs.Create));
  protected readonly canDelete = computed(() => {
    const kind = this.row()?.kind;
    return !!kind && KitchenDeleteDialog.allowed(this.permissions, kind);
  });

  // ─── the question before a write-off ───
  private readonly main = viewChild('main', { read: ElementRef<HTMLElement> });
  /** The API takes the goods from the line's own store, or from the kitchen's when there is no line. */
  protected readonly whatLeaves = computed(() => {
    const row = this.row();
    const items = countAr(row?.lines.length ?? 0, 'صنف واحد', 'صنفان', 'أصناف', 'صنفًا');
    return `يخرج ${items} من ${row?.lineId ? 'مخزن البند' : 'مخزن المطبخ'} بمجرد التأكيد.`;
  });
  protected readonly confirmation = computed(() => `تأكيد: إتلاف ${countAr(this.row()?.lines.length ?? 0, 'صنف واحد', 'صنفين', 'أصناف', 'صنفًا')}`);
  /** The confirmation takes the button's own place, so the second click of a double click never gives it. */
  protected press(event: MouseEvent): void {
    if (event.detail > 1) return;
    if (this.asking()) this.confirmed.emit();
    else this.asked.emit(true);
  }
  /** A key held down presses the button again and again. */
  protected ignoreHeld(event: Event): void {
    if ((event as KeyboardEvent).repeat) event.preventDefault();
  }
  /** Its button goes away with the question, so the focus moves to the main one first. */
  protected takeBack(): void {
    this.main()?.nativeElement.querySelector('button')?.focus();
    this.asked.emit(false);
  }

  protected readonly title = computed(() => {
    const row = this.row();
    return row ? itemsText(row.lines) : 'الصادر';
  });
  protected readonly pill = computed(() => kitchenPill('kitchenDocumentStatus', this.row()?.status));
  /** The list asks for the names. */
  protected readonly warehouse = computed(() => this.reference.warehouses().get(this.row()?.warehouseId ?? '')?.nameAr ?? '—');
}
