import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { fundCheck } from '@data/finance/fund-check';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnOrderDetail, SpnOrderLineItem, SpnOrderSummary } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsFundNote } from '@ui/fund-note/fund-note';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsCellTemplateDirective, AmsTable } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { SpnExecuteWindow } from './spn-execute-window';
import { financeStateVariant, deliveryVariant, fundingVariant, httpError, orderStatusVariant, recipientLink, recipientText, spnLabel } from '../spn-shared';
import { SpnRecipientName } from '../spn-recipient-name';
import { spnTable } from '../spn-table';

const PROOF_EXTENSIONS: readonly string[] = ['.jpg', '.jpeg', '.png', '.pdf'];

/**
 * SPN «أمر الصرف» window (`/api/spn/orders/{id}`): execute in one step from Prepared (the fund's balance is checked then; NOAPP),
 * cancel while nothing is paid (Prepared, Approved, or a cash order whose Finance document was undone), and — once its money is out — confirm each line: delivered with a proof, or not received with a note.
 */
@Component({
  selector: 'app-spn-order-window',
  imports: [RouterLink, AmsButton, AmsCellTemplateDirective, AmsDate, AmsDialog, AmsField, AmsFileDrop, AmsFundNote, AmsLoadError, AmsLoading, AmsMenuButton, AmsOpener, AmsPill, AmsReasonDialog, AmsTable, SpnExecuteWindow, SpnRecipientName],
  template: `
    <ams-dialog [(open)]="open" [title]="detail() ? 'أمر الصرف ' + detail()!.order.number : 'أمر الصرف'" size="lg" [showSave]="false" cancelLabel="إغلاق" testId="spn-order-window">
      @if (detail(); as d) {
        <div class="ams-table-list even sp-body">
        <div class="btnrow">
          <ams-pill [variant]="statusVariant(d.order.status)">{{ label('spnOrderStatus', d.order.status) }}</ams-pill>
          @if (d.order.financeState) {
            <ams-pill [variant]="financeVariant(d.order.financeState)" data-testid="spn-order-finance">{{ label('financeState', d.order.financeState) }}</ams-pill>
          }
        </div>

        <dl class="review">
          <dt>الكفالة</dt><dd><span dir="ltr">{{ d.order.sponsorshipNumber }}</span> — {{ d.order.sponsorshipNameAr }}</dd>
          <dt>الصندوق</dt><dd>{{ d.order.fundNameAr ?? '—' }}</dd>
          <dt>النوع</dt><dd>{{ label('spnNature', d.order.kind) }}</dd>
          <dt>الإجمالي</dt><dd>{{ money(d.order.total) }}</dd>
          <dt>البنود</dt><dd>{{ d.order.confirmedCount }} / {{ d.order.lineCount }} مؤكَّد</dd>
          <dt>أُعدّ في</dt><dd><ams-date [value]="d.order.createdAtUtc" [time]="true" /></dd>
          @if (d.order.approvedAtUtc) { <dt>اعتُمد في</dt><dd><ams-date [value]="d.order.approvedAtUtc" [time]="true" /></dd> }
          @if (d.order.executedAtUtc) { <dt>نُفّذ في</dt><dd><ams-date [value]="d.order.executedAtUtc" [time]="true" /></dd> }
          @if (d.fundBalanceAtExecution !== null) { <dt>رصيد الصندوق عند التنفيذ</dt><dd>{{ money(d.fundBalanceAtExecution) }}</dd> }
          @if (d.order.cancelReason) { <dt>سبب الإلغاء</dt><dd>{{ d.order.cancelReason }}</dd> }
          @if (d.notes) { <dt>ملاحظات</dt><dd>{{ d.notes }}</dd> }
        </dl>
        @if (fund(); as f) {
          <ams-fund-note [fund]="f" [money]="money" />
        }

        <h3 class="sec">البنود</h3>
            <ams-table data-testid="spn-order-lines" label="البنود" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="lineTable.columns" [cellText]="lineTable.cellText" [rows]="d.lines" [rowId]="byId">
                <ng-template amsCellTemplate="need" let-row><span class="ams-row__name" [title]="row.needTitleAr ?? ''">{{ row.needTitleAr ?? '—' }}</span><span class="ams-row__sub"><bdi dir="ltr">{{ row.needNumber }}</bdi></span></ng-template>
                <ng-template amsCellTemplate="recipient" let-row><a class="link" [routerLink]="recipientLink(row.recipient)" [title]="recipientText(row.recipient)"><app-spn-recipient-name [of]="row.recipient" /></a>@if (row.beneficiaryNameAr) { <span class="ams-row__sub">{{ row.beneficiaryNameAr }}</span> }</ng-template>
                <ng-template amsCellTemplate="amount" let-row>{{ lineTable.cellText(row, 'amount') }}@if (row.warehouseNameAr) { <span class="ams-row__sub">({{ row.warehouseNameAr }})</span> }</ng-template>
                <ng-template amsCellTemplate="funding" let-row><ams-pill [variant]="fundingVariant(row.fundedBy)">{{ label('spnFunding', row.fundedBy) }}</ams-pill>@if (row.memberNameAr) { <span class="ams-row__sub">{{ row.memberNameAr }}</span> }</ng-template>
                <ng-template amsCellTemplate="issue" let-row>@if (row.issueNumber) { <bdi dir="ltr">{{ row.issueNumber }}</bdi><span class="ams-row__sub">{{ label('spnIssueStatus', row.issueStatus) }}</span> } @else { — }</ng-template>
                <ng-template amsCellTemplate="delivery" let-row><ams-pill [variant]="deliveryVariant(row.delivery)">{{ label('spnDelivery', row.delivery) }}</ams-pill>@if (row.proofFileName) { <span class="ams-row__sub"><ams-opener (click)="downloadProof(row)">الإثبات</ams-opener></span> } @else if (row.deliveryNote) { <span class="ams-row__sub" [title]="row.deliveryNote">{{ row.deliveryNote }}</span> }</ng-template>
                <ng-template amsCellTemplate="actions" let-row>
                  @if (d.order.status === 'Executed' && row.delivery === 'Pending' && moneyIsOut(d.order) && canPrepare()) {
                    <span class="cell-actions"><ams-button variant="ghost" size="sm" (click)="startConfirm(row)">تأكيد</ams-button></span>
                  }
                </ng-template>
            </ams-table>
        </div>
      } @else if (loadError()) {
        <ams-load-error [message]="loadError()" hint="" (retried)="load()" />
      } @else {
        <ams-loading />
      }
      <span amsDialogFooter class="foot">
        @if (detail(); as d) {
          @if ((d.order.status === 'Prepared' || d.order.status === 'Approved') && canPrepare()) {
            <ams-button variant="primary" [disabled]="busy()" (click)="d.order.kind === 'Cash' ? executing.set(d.order.id) : run(api.executeOrder(d.order.id), 'نُفّذ الأمر.')" data-testid="spn-order-execute">تنفيذ</ams-button>
          }
          <ams-menu-button label="تصدير" icon="download" variant="secondary" testId="spn-order-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run([d.order.id], $event)" />
          @if (cancellable(d.order) && canPrepare()) {
            <span class="apart"><ams-button variant="danger" [disabled]="busy()" (click)="cancelling.set(true)" data-testid="spn-order-cancel">إلغاء الأمر</ams-button></span>
          }
        }
      </span>
    </ams-dialog>
    <!-- PTY P6: a cash order's «تنفيذ» goes through the execute window (shortfall, the two choices, the account). -->
    <app-spn-execute-window [orderId]="executing()" [fund]="fund()" (closed)="executing.set(null)" (executed)="onExecuted()" />

    <ams-dialog [open]="!!confirming()" (openChange)="!$event && confirming.set(null)" title="تأكيد الاستلام" size="sm" saveLabel="تأكيد" [busy]="busy()" (saved)="confirm()" testId="spn-line-confirm">
      @if (confirming(); as l) {
        <p><span dir="ltr">{{ l.needNumber }}</span> {{ l.needTitleAr }} — <app-spn-recipient-name [of]="l.recipient" /></p>
        <div class="btnrow" role="radiogroup" aria-label="النتيجة">
          <label class="check"><input type="radio" name="spn-delivered" [checked]="delivered()" (change)="delivered.set(true)" /> سُلّم</label>
          <label class="check"><input type="radio" name="spn-delivered" [checked]="!delivered()" (change)="delivered.set(false)" /> لم يُستلم</label>
        </div>
        @if (delivered()) {
          <ams-file-drop label="إثبات الاستلام (صورة أو PDF، حتى 10 م.ب)" [allowedExtensions]="proofExtensions" [maxMb]="10" (fileSelected)="file.set($event)" (cleared)="file.set(null)" />
        }
        <ams-field kind="textarea" [label]="delivered() ? 'ملاحظة (اختياري)' : 'السبب'" [(value)]="note" />
        @if (dialogError()) {
          <p class="error" role="alert">{{ dialogError() }}</p>
        }
      }
    </ams-dialog>

    <ams-reason-dialog [open]="cancelling()" (openChange)="!$event && cancelling.set(false)" title="إلغاء أمر الصرف" fieldLabel="السبب" confirmLabel="إلغاء الأمر" (confirmed)="cancel($event)" />
  `,
  styleUrl: '../spn.scss',
})
export class SpnOrderWindow {
  protected readonly byId = (r: { readonly id: string }): string => r.id;
  protected readonly lineTable = spnTable<SpnOrderLineItem>([
    { key: 'need', label: 'الاحتياج', stackRole: 'main', text: (l) => l.needTitleAr ?? '—' },
    { key: 'recipient', label: 'المستفيد', text: (l) => recipientText(l.recipient) },
    { key: 'due', label: 'الاستحقاق', text: (l) => formatDateOnly(l.dueDate) },
    { key: 'amount', label: 'المبلغ / الكمية', numeric: true, text: (l) => (l.quantity === null ? money(l.amount) : `${l.quantity} ${l.itemNameAr ?? ''}`.trim()) },
    { key: 'funding', label: 'التمويل', text: (l) => spnLabel('spnFunding', l.fundedBy) },
    { key: 'issue', label: 'إذن الصرف', text: (l) => l.issueNumber ?? '—' },
    { key: 'delivery', label: 'الاستلام', stackRole: 'end', text: (l) => spnLabel('spnDelivery', l.delivery) },
    { key: 'actions', label: 'إجراءات', stackRole: 'action', text: () => '' },
  ]);
  protected readonly recipientText = recipientText;
  protected readonly recipientLink = recipientLink;
  protected readonly api = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly exporting = injectDocumentsExport('spn-orders', true);
  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly statusVariant = orderStatusVariant;
  protected readonly financeVariant = financeStateVariant;
  protected readonly fundingVariant = fundingVariant;
  protected readonly deliveryVariant = deliveryVariant;
  protected readonly proofExtensions = PROOF_EXTENSIONS;

  readonly open = model(false);
  readonly orderId = input<string | null>(null);
  readonly changed = output<void>();

  protected readonly canPrepare = computed(() => this.permissions.has(BeneficiariesPermissions.SponsorOrders.Prepare));
  protected readonly detail = signal<SpnOrderDetail | null>(null);
  protected readonly cancellable = (o: SpnOrderSummary): boolean =>
    o.status === 'Prepared' || o.status === 'Approved'
    || (o.kind === 'Cash' && (o.status === 'Executed' || o.status === 'Completed') && (o.financeState === 'Rejected' || o.financeState === 'Cancelled' || o.financeState === 'Reversed'));
  /** The API confirms no delivery of cash that has not left the pocket. */
  protected readonly moneyIsOut = (o: SpnOrderSummary): boolean => o.kind !== 'Cash' || o.financeState === 'Posted';
  protected readonly loadError = signal('');
  protected readonly busy = signal(false);
  protected readonly cancelling = signal(false);
  protected readonly confirming = signal<SpnOrderLineItem | null>(null);
  protected readonly delivered = signal(true);
  protected readonly file = signal<File | null>(null);
  protected readonly note = signal<string | null>('');
  protected readonly dialogError = signal('');
  /** association_docs#138: does the fund cover a cash order that is not executed yet? A warning only. */
  protected readonly fund = fundCheck(() => {
    const d = this.detail();
    return d?.order.kind === 'Cash' && (d.order.status === 'Prepared' || d.order.status === 'Approved') ? { url: `/api/spn/orders/${d.order.id}`, record: d } : null;
  });

  constructor() {
    effect(() => {
      const id = this.orderId();
      if (this.open() && id) untracked(() => void this.load());
    });
  }

  async load(): Promise<void> {
    const id = this.orderId();
    if (!id) return;
    this.loadError.set('');
    this.detail.set(null);
    try {
      this.detail.set(await firstValueFrom(this.api.order(id)));
    } catch (e) {
      const http = httpError(e);
      this.loadError.set(http ? this.errors.messageFor(http) : 'تعذّر تحميل أمر الصرف.');
    }
  }

  protected startConfirm(line: SpnOrderLineItem): void {
    this.delivered.set(true);
    this.file.set(null);
    this.note.set('');
    this.dialogError.set('');
    this.confirming.set(line);
  }

  protected confirm(): void {
    const line = this.confirming();
    const d = this.detail();
    if (!line || !d) return;
    const note = (this.note() ?? '').trim() || null;
    if (this.delivered() && !this.file()) {
      this.dialogError.set('أرفق إثبات الاستلام.');
      return;
    }
    if (!this.delivered() && !note) {
      this.dialogError.set('اكتب سبب عدم الاستلام.');
      return;
    }
    this.run(this.api.confirmLine(d.order.id, line.id, this.delivered(), note, this.delivered() ? this.file() : null), 'أُكّد البند.', () => this.confirming.set(null));
  }

  protected cancel(reason: string): void {
    const d = this.detail();
    this.cancelling.set(false);
    if (d) this.run(this.api.cancelOrder(d.order.id, reason), 'أُلغي الأمر.');
  }

  protected downloadProof(line: SpnOrderLineItem): void {
    const d = this.detail();
    if (!d) return;
    this.api.downloadProof(d.order.id, line.id, line.proofFileName ?? 'proof').catch((e: unknown) => {
      const http = httpError(e);
      this.toast.show(http ? this.errors.messageFor(http) : 'تعذّر تنزيل الإثبات.', 'danger');
    });
  }

  /** PTY P6: the cash order being executed in the execute window. */
  protected readonly executing = signal<string | null>(null);

  protected async onExecuted(): Promise<void> {
    this.executing.set(null);
    this.changed.emit();
    await this.load();
    const state = this.detail()?.order.financeState;
    const kind = this.detail()?.order.kind;
    this.toast.show(kind !== 'Cash' ? 'نُفّذ الأمر.' : state === 'Posted' ? 'نُفّذ الأمر ورُحّل مستند الصرف.' : 'نُفّذ الأمر — مستند الصرف بانتظار الترحيل.', 'success');
  }

  protected run(call: Observable<unknown>, done: string, after?: () => void): void {
    this.busy.set(true);
    this.dialogError.set('');
    firstValueFrom(call)
      .then(() => {
        this.toast.show(done, 'success');
        after?.();
        this.changed.emit();
        void this.load();
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        const text = http ? this.errors.messageFor(http) : 'تعذّر تنفيذ الإجراء.';
        if (this.confirming()) this.dialogError.set(text);
        else this.toast.show(text, 'danger');
      })
      .finally(() => this.busy.set(false));
  }
}
