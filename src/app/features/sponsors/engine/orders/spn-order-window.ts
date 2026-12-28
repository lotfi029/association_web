import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { fundCheck } from '@data/finance/fund-check';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnOrderDetail, SpnOrderLineItem, SpnOrderSummary } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsFundNote } from '@ui/fund-note/fund-note';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { ToastBus } from '@util/toast-bus';
import { SpnExecuteWindow } from './spn-execute-window';
import { financeStateVariant, deliveryVariant, fundingVariant, httpError, orderStatusVariant, recipientLink, recipientText, spnLabel } from '../spn-shared';

const PROOF_EXTENSIONS: readonly string[] = ['.jpg', '.jpeg', '.png', '.pdf'];

/**
 * SPN «أمر الصرف» window (`/api/spn/orders/{id}`): execute in one step from Prepared (the fund's balance is checked then; NOAPP),
 * cancel while nothing is paid (Prepared, Approved, or a cash order whose Finance document was undone), and — once its money is out — confirm each line: delivered with a proof, or not received with a note.
 */
@Component({
  selector: 'app-spn-order-window',
  imports: [RouterLink, AmsButton, AmsDate, AmsDialog, AmsField, AmsFileDrop, AmsFundNote, AmsPill, AmsReasonDialog, SpnExecuteWindow],
  template: `
    <ams-dialog [(open)]="open" [title]="detail() ? 'أمر الصرف ' + detail()!.order.number : 'أمر الصرف'" size="lg" [showSave]="false" cancelLabel="إغلاق" testId="spn-order-window">
      @if (detail(); as d) {
        <div class="btnrow">
          <ams-pill [variant]="statusVariant(d.order.status)">{{ label('spnOrderStatus', d.order.status) }}</ams-pill>
          @if (d.order.financeState) {
            <ams-pill [variant]="financeVariant(d.order.financeState)" data-testid="spn-order-finance">{{ label('financeState', d.order.financeState) }}</ams-pill>
          }
          <span class="spacer"></span>
          @if ((d.order.status === 'Prepared' || d.order.status === 'Approved') && canPrepare()) {
            <ams-button variant="primary" [disabled]="busy()" (click)="d.order.kind === 'Cash' ? executing.set(d.order.id) : run(api.executeOrder(d.order.id), 'نُفّذ الأمر.')" data-testid="spn-order-execute">تنفيذ</ams-button>
          }
          @if (cancellable(d.order) && canPrepare()) {
            <ams-button variant="danger" [disabled]="busy()" (click)="cancelling.set(true)" data-testid="spn-order-cancel">إلغاء الأمر</ams-button>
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
        <div class="table-wrap">
          <table class="sp-table" data-testid="spn-order-lines">
            <thead><tr><th>الاحتياج</th><th>المستفيد</th><th>الفرد</th><th>الاستحقاق</th><th>المبلغ / الكمية</th><th>التمويل</th><th>إذن الصرف</th><th>الاستلام</th><th></th></tr></thead>
            <tbody>
              @for (l of d.lines; track l.id) {
                <tr>
                  <td><span dir="ltr">{{ l.needNumber }}</span> {{ l.needTitleAr }}</td>
                  <td><a [routerLink]="recipientLink(l.recipient)">{{ recipientText(l.recipient) }}</a></td>
                  <td>{{ l.beneficiaryNameAr ?? '—' }}</td>
                  <td><ams-date [value]="l.dueDate" /></td>
                  <td class="num">
                    @if (l.quantity !== null) { {{ l.quantity }} {{ l.itemNameAr }}@if (l.warehouseNameAr) { <span class="muted">({{ l.warehouseNameAr }})</span> } } @else { {{ money(l.amount) }} }
                  </td>
                  <td><ams-pill [variant]="fundingVariant(l.fundedBy)">{{ label('spnFunding', l.fundedBy) }}</ams-pill>@if (l.memberNameAr) { {{ l.memberNameAr }} }</td>
                  <td>@if (l.issueNumber) { <span dir="ltr">{{ l.issueNumber }}</span> <span class="muted">{{ label('spnIssueStatus', l.issueStatus) }}</span> } @else { — }</td>
                  <td>
                    <ams-pill [variant]="deliveryVariant(l.delivery)">{{ label('spnDelivery', l.delivery) }}</ams-pill>
                    @if (l.deliveryNote) { <span class="muted">{{ l.deliveryNote }}</span> }
                    @if (l.proofFileName) { <button class="linkbtn" (click)="downloadProof(l)">الإثبات</button> }
                  </td>
                  <td class="actions">
                    @if (d.order.status === 'Executed' && l.delivery === 'Pending' && moneyIsOut(d.order) && canPrepare()) {
                      <ams-button variant="ghost" size="sm" (click)="startConfirm(l)">تأكيد</ams-button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else if (loadError()) {
        <p class="error" role="alert">{{ loadError() }} <button class="linkbtn" (click)="load()">إعادة المحاولة</button></p>
      } @else {
        <p class="muted">جارٍ التحميل…</p>
      }
    </ams-dialog>
    <!-- PTY P6: a cash order's «تنفيذ» goes through the execute window (shortfall, the two choices, the account). -->
    <app-spn-execute-window [orderId]="executing()" [fund]="fund()" (closed)="executing.set(null)" (executed)="onExecuted()" />

    <ams-dialog [open]="!!confirming()" (openChange)="!$event && confirming.set(null)" title="تأكيد الاستلام" size="sm" saveLabel="تأكيد" [busy]="busy()" (saved)="confirm()" testId="spn-line-confirm">
      @if (confirming(); as l) {
        <p><span dir="ltr">{{ l.needNumber }}</span> {{ l.needTitleAr }} — {{ recipientText(l.recipient) }}</p>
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
  protected readonly recipientText = recipientText;
  protected readonly recipientLink = recipientLink;
  protected readonly api = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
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
