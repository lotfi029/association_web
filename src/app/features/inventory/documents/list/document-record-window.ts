import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, model, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number as formatNumber } from '@core/format/format';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import type { DocumentSummary } from '@data/inventory/models/document.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCardHeader } from '@ui/card-header/card-header';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsPill } from '@ui/pill/pill';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { docStatusPill, docTypeText } from '../shared/document-rules';

/**
 * J (D-2, J2, R11): the floating record window a document row opens - type, number, status, the lines, and a footer with
 * «فتح الصفحة كاملة» and «إرسال…» (only when the server lists `submit` in `allowedActions`). «إرسال…» switches to its
 * confirm window; the submit sends `If-Match` with the read version (a 409 `Doc.Stale` shows the server's text). Every other
 * action stays on the full page - the window never re-implements the document form.
 */
@Component({
  selector: 'app-document-record-window',
  imports: [AmsButton, AmsCardHeader, AmsDate, AmsDialog, AmsPill],
  template: `
    <ams-dialog
      [(open)]="open"
      size="lg"
      [title]="title()"
      [subtitle]="subtitle()"
      [showSave]="false"
      cancelLabel="إغلاق"
      testId="doc-record-window"
    >
      @if (detail.value(); as d) {
        @let h = d.header;
        <div class="rw-head">
          <ams-pill [variant]="pill().variant">{{ pill().label }}</ams-pill>
          <span>التاريخ: <ams-date [value]="h.postingDate" /></span>
          @if (h.sourceWarehouseId) {
            <span>من: {{ warehouseName(h.sourceWarehouseId) }}</span>
          }
          @if (h.targetWarehouseId) {
            <span>إلى: {{ warehouseName(h.targetWarehouseId) }}</span>
          }
        </div>
        <ams-card-header heading="الأسطر" [count]="d.lines.length" />
        <table class="rw-lines">
          <thead>
            <tr><th>الصنف</th><th class="num">الكمية</th></tr>
          </thead>
          <tbody>
            @for (l of d.lines; track l.id) {
              <tr><td>{{ l.itemNameAr }} <span class="faint" dir="ltr">{{ l.itemCode }}</span></td><td class="num">{{ fmt(l.qty) }}</td></tr>
            }
          </tbody>
        </table>
        @if (error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
        <div class="j-footbar rw-foot">
          <ams-button variant="secondary" data-testid="doc-open-full" (click)="openFull()">فتح الصفحة كاملة</ams-button>
          @if (d.allowedActions.includes('submit')) {
            @if (!confirming()) {
              <ams-button variant="primary" data-testid="doc-submit-open" (click)="confirming.set(true)">إرسال…</ams-button>
            } @else {
              <span class="rw-confirm">إرسال المستند نهائي؛ التصحيح بمرتجع أو تسوية.</span>
              <ams-button variant="secondary" (click)="confirming.set(false)">رجوع</ams-button>
              <ams-button variant="primary" data-testid="doc-submit" [disabled]="busy()" (click)="submit()">إرسال</ams-button>
            }
          }
        </div>
      } @else if (detail.error()) {
        <p class="error" role="alert">المستند غير موجود أو خارج صلاحياتك.</p>
      } @else {
        <p class="faint">جارٍ التحميل…</p>
      }
    </ams-dialog>
  `,
  styles: `
    .rw-head { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 10px; font-size: 13px; }
    .rw-lines { width: 100%; border-collapse: collapse; font-size: 13px; }
    .rw-lines th, .rw-lines td { padding: 6px 10px; border-bottom: 1px solid var(--border-card); text-align: start; height: 36px; }
    .rw-lines th { background: var(--th-bg); color: var(--th-fg); font-size: 12px; }
    .num { text-align: end; font-family: var(--font-num); }
    .faint { color: var(--text-3); font-size: 12px; }
    .rw-foot { margin-top: 12px; }
    .rw-confirm { font-size: 12px; color: var(--warning); }
    .error { color: var(--danger); }
  `,
})
export class DocumentRecordWindow {
  private readonly api = inject(DocumentsApiService);
  private readonly router = inject(Router);
  private readonly reference = inject(ReferenceStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly row = input<DocumentSummary | null>(null);
  readonly changed = output<void>();

  protected readonly confirming = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly tick = signal(0);

  protected readonly detail = safeRxResource({
    params: () => (this.open() && this.row() ? { id: this.row()!.id, type: this.row()!.docType, t: this.tick() } : null),
    stream: ({ params }) => (params ? this.api.get(params.type, params.id) : of(undefined)),
  });

  protected readonly title = computed(() => (this.row() ? `${docTypeText(this.row()!)} ${this.row()!.number}` : 'مستند'));
  protected readonly subtitle = computed(() => null);
  protected readonly pill = computed(() => docStatusPill(this.detail.value()?.header.status ?? this.row()?.status ?? 'Draft'));
  protected readonly fmt = (n: number) => formatNumber(n);

  protected warehouseName(id: string): string {
    return this.reference.warehouses().get(id)?.nameAr ?? '—';
  }

  protected openFull(): void {
    const r = this.row();
    if (!r) return;
    this.open.set(false);
    void this.router.navigate(['/inventory/documents', r.id]);
  }

  protected async submit(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.submit(d.header.docType, d.header.id, d.version));
      this.toast.show('تم إرسال المستند.', 'success');
      this.confirming.set(false);
      this.tick.update((t) => t + 1);
      this.changed.emit();
    } catch (e: unknown) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }
}
