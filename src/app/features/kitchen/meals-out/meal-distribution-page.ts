import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map, type Observable } from 'rxjs';
import { formatDateOnly, formatInstantCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { withParsedBlobError } from '@core/http/blob-error';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import type { DeliveredLine, MealDistributionLineItem, MealDistributionSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { kitchenPill } from '../shared/kitchen-pill';
import { recipientText } from './recipient-text';

const PROOF_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.pdf'] as const;
const LIST = '/kitchen/meals';

/**
 * KW6 (BRD MD-4..MD-10, prototype `meals`) — one meal distribution (`/kitchen/meal-distributions/:id`). Draft → «اعتماد» →
 * «صرف» (the batches are allocated FEFO here, all or nothing - the allocations are listed per line) → «تسليم» (actual date,
 * receiver name, each line once with its delivered servings - a shortfall needs a reason and becomes waste) - or «إلغاء» with
 * a reason (after dispatch the servings go back to unexpired batches, else to waste). The delivery proof (MD-8) is uploaded
 * once Dispatched or Delivered (.jpg / .jpeg / .png / .pdf ≤ 10 MB, checked here first) and downloaded as an authenticated
 * blob. «حذف» is the kitchen delete dialog.
 */
@Component({
  selector: 'app-kitchen-meal-distribution-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsCard,
    AmsConfirmDialog,
    AmsDialog,
    AmsEmpty,
    AmsField,
    AmsFileDrop,
    AmsPill,
    AmsReasonDialog,
    KitchenDeleteDialog,
  ],
  template: `
    <p><a [routerLink]="LIST" [queryParams]="{ tab: 'distributions' }">← صرف الوجبات</a></p>

    @if (detail.isLoading() && !detail.hasValue()) {
      <div class="loading">جارٍ التحميل…</div>
    } @else if (notFound()) {
      <ams-empty message="الصرف غير موجود أو خارج مطابخك." />
    } @else if (detail.error()) {
      <p class="inline-error" role="alert">تعذّر تحميل الصرف. <ams-button size="sm" (click)="detail.reload()">إعادة المحاولة</ams-button></p>
    } @else if (d(); as d) {
      <div class="pagehead">
        <div>
          <h1>صرف وجبات <span class="ltr">{{ d.number }}</span></h1>
          <p>
            <ams-pill [variant]="pill(d.status).variant">{{ pill(d.status).label }}</ams-pill>
            {{ enumLabel('mealDistributionMode', d.mode) }} — {{ recipient() }}
          </p>
        </div>
        <div class="actions">
          @if (d.status === 'Draft' && canConfirm()) {
            <ams-button variant="primary" [disabled]="busy()" (click)="approveOpen.set(true)" data-testid="kmd-approve">اعتماد</ams-button>
          }
          @if (d.status === 'Approved' && canConfirm()) {
            <ams-button variant="primary" [disabled]="busy()" (click)="dispatchOpen.set(true)" data-testid="kmd-dispatch">صرف</ams-button>
          }
          @if (d.status === 'Dispatched' && canConfirm()) {
            <ams-button variant="primary" [disabled]="busy()" (click)="startDeliver(d)" data-testid="kmd-deliver">تسليم</ams-button>
          }
          @if (d.status !== 'Delivered' && d.status !== 'Cancelled' && permissions.has(P.MealDistributions.Cancel)) {
            <ams-button variant="secondary" [disabled]="busy()" (click)="cancelOpen.set(true)">إلغاء الصرف</ams-button>
          }
          @if (canDelete) {
            <ams-button variant="ghost" (click)="deleteDialog().start()">حذف</ams-button>
          }
        </div>
      </div>

      @if (actionError(); as e) {
        <p class="note note--danger" role="alert">{{ e }}</p>
      }

      <ams-card heading="البيانات">
        <dl class="kv">
          <dt>المطبخ</dt>
          <dd>{{ kitchenName(d.kitchenId) }}</dd>
          <dt>النوع</dt>
          <dd>{{ enumLabel('mealDistributionMode', d.mode) }}</dd>
          <dt>إلى</dt>
          <dd>{{ recipient() }}</dd>
          <dt>التاريخ المخطط</dt>
          <dd>{{ formatDateOnly(d.plannedDate) }}</dd>
          <dt>تاريخ التسليم</dt>
          <dd>{{ formatDateOnly(d.actualDate) }}</dd>
          <dt>صُرف في</dt>
          <dd>{{ formatInstantCairo(d.dispatchedAtUtc) }}</dd>
          <dt>المستلم</dt>
          <dd>{{ d.receiverName || '—' }}</dd>
          @if (d.mode !== 'Bulk' && d.recipientNote) {
            <dt>ملاحظة</dt>
            <dd>{{ d.recipientNote }}</dd>
          }
          @if (d.shortfallReason) {
            <dt>سبب النقص</dt>
            <dd>{{ d.shortfallReason }}</dd>
          }
          @if (d.cancelReason) {
            <dt>سبب الإلغاء</dt>
            <dd>{{ d.cancelReason }}</dd>
          }
        </dl>
      </ams-card>

      <ams-card heading="السطور">
        <table class="lines">
          <thead>
            <tr>
              <th>الوجبة</th>
              @if (d.mode === 'Beneficiaries') {
                <th>الأسرة</th>
              }
              @if (d.mode === 'Sponsor') {
                <th>الكفيل / المتبرع</th>
              }
              <th class="num">مطلوب</th>
              <th class="num">مصروف</th>
              <th class="num">مسلَّم</th>
              <th>الدفعات</th>
            </tr>
          </thead>
          <tbody>
            @for (l of d.lines; track l.id) {
              <tr>
                <td>{{ l.mealNameAr ?? '—' }}</td>
                @if (d.mode === 'Beneficiaries') {
                  <td>{{ familyName(l.familyId) }}</td>
                }
                @if (d.mode === 'Sponsor') {
                  <td>{{ l.supplierNameAr ?? '—' }}</td>
                }
                <td class="num">{{ number(l.requested) }}</td>
                <td class="num">{{ number(l.dispatched) }}</td>
                <td class="num">{{ number(l.delivered) }}</td>
                <td>
                  @if (l.allocations.length) {
                    @for (a of l.allocations; track a.batchId; let last = $last) {
                      <span class="ltr">{{ a.batchNumber ?? '—' }}</span> × {{ number(a.qty) }}{{ last ? '' : '، ' }}
                    }
                  } @else if (l.overrideBatchId) {
                    دفعة محددة يدويًا
                  } @else {
                    —
                  }
                </td>
              </tr>
            }
          </tbody>
          <tfoot>
            <tr>
              <th [attr.colspan]="d.mode === 'Beneficiaries' ? 2 : 1">الإجمالي</th>
              <th class="num">{{ number(d.requested) }}</th>
              <th class="num">{{ number(d.dispatched) }}</th>
              <th class="num">{{ number(d.delivered) }}</th>
              <th></th>
            </tr>
          </tfoot>
        </table>
      </ams-card>

      <ams-card heading="إثبات التسليم">
        @if (d.proofFileName) {
          <p>
            <span class="ltr">{{ d.proofFileName }}</span>
            <ams-button size="sm" variant="secondary" (click)="downloadProof(d)" data-testid="kmd-proof-download">تنزيل</ams-button>
          </p>
        } @else {
          <p class="muted">لا يوجد إثبات مرفق.</p>
        }
        @if (canUploadProof()) {
          <ams-file-drop
            [label]="d.proofFileName ? 'استبدال الإثبات — اسحب ملفًا أو اضغط للاختيار' : 'إرفاق صورة أو ملف إثبات التسليم'"
            [allowedExtensions]="proofExtensions"
            [maxMb]="10"
            [disabled]="busy()"
            (fileSelected)="uploadProof($event)"
          />
        } @else if (d.status === 'Draft' || d.status === 'Approved') {
          <p class="muted">يُرفق الإثبات بعد الصرف.</p>
        }
        @if (proofError(); as e) {
          <p class="inline-error" role="alert">{{ e }}</p>
        }
      </ams-card>

      <ams-confirm-dialog
        [(open)]="approveOpen"
        title="اعتماد الصرف"
        description="بعد الاعتماد يمكن صرف الوجبات من الدفعات."
        [danger]="false"
        confirmLabel="اعتماد"
        (confirmed)="run(api.approve(d.id), 'اعتُمد الصرف.')"
      />
      <ams-confirm-dialog
        [(open)]="dispatchOpen"
        title="صرف الوجبات"
        description="تُخصم الحصص من الدفعات المتاحة بالأقرب انتهاءً أولًا — كلها أو لا شيء."
        [danger]="false"
        confirmLabel="صرف"
        (confirmed)="run(api.dispatch(d.id), 'صُرفت الوجبات من الدفعات.')"
      />
      <ams-reason-dialog
        [(open)]="cancelOpen"
        title="إلغاء الصرف"
        [description]="d.status === 'Dispatched' ? 'تعود الحصص إلى دفعاتها إن لم تنتهِ صلاحيتها، وإلا تُسجَّل هدرًا.' : ''"
        confirmLabel="إلغاء الصرف"
        (confirmed)="run(api.cancel(d.id, $event.trim() || null), 'أُلغي الصرف.')"
      />

      <ams-dialog
        [(open)]="deliverOpen"
        title="تسليم الصرف"
        size="md"
        saveLabel="تأكيد التسليم"
        [busy]="busy()"
        testId="kmd-deliver-dialog"
        (saved)="deliver(d)"
      >
        <div class="formgrid">
          <ams-field label="تاريخ التسليم" kind="date" [maxDate]="today" [value]="actualDate()" (valueChange)="actualDate.set($any($event) ?? '')" />
          <ams-field label="اسم المستلم" [value]="receiverName()" (valueChange)="receiverName.set($any($event) ?? '')" />
        </div>
        <table class="lines" style="margin-top: var(--s3)">
          <thead>
            <tr>
              <th>الوجبة</th>
              <th class="num">مصروف</th>
              <th>مسلَّم</th>
            </tr>
          </thead>
          <tbody>
            @for (l of d.lines; track l.id) {
              <tr>
                <td>{{ l.mealNameAr ?? '—' }}{{ d.mode === 'Beneficiaries' ? ' — ' + familyName(l.familyId) : d.mode === 'Sponsor' ? ' — ' + (l.supplierNameAr ?? '—') : '' }}</td>
                <td class="num">{{ number(l.dispatched) }}</td>
                <td>
                  <ams-field
                    class="qty-input"
                    kind="number"
                    [aria-label]="'الحصص المسلّمة من ' + (l.mealNameAr ?? '')"
                    [minValue]="0"
                    [maxValue]="l.dispatched"
                    [step]="1"
                    [value]="deliveredOf(l)"
                    (valueChange)="setDelivered(l.id, $event)"
                  />
                </td>
              </tr>
            }
          </tbody>
        </table>
        @if (isShort(d)) {
          <ams-field kind="textarea" label="سبب النقص (تُسجَّل الحصص الناقصة هدرًا)" [value]="shortfallReason()" (valueChange)="shortfallReason.set($any($event) ?? '')" />
        }
        @if (deliverError(); as e) {
          <p class="inline-error" role="alert">{{ e }}</p>
        }
      </ams-dialog>
    }

    <app-kitchen-delete-dialog kind="distribution" label="الصرف" [id]="id()" (deleted)="onDeleted()" />
  `,
  styleUrl: '../store/kw-tabs.scss',
  styles: `
    ams-card {
      display: block;
      margin-bottom: var(--s4);
    }
  `,
})
export class MealDistributionPage {
  protected readonly api = inject(KitchenMealsOutApiService);
  private readonly router = inject(Router);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly scope = inject(ScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly P = KitchenPermissions;
  protected readonly LIST = LIST;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly number = number;
  protected readonly proofExtensions = PROOF_EXTENSIONS;
  protected readonly today = todayCairo();
  protected readonly canDelete = KitchenDeleteDialog.allowed(this.permissions, 'distribution');
  protected readonly deleteDialog = viewChild.required(KitchenDeleteDialog);

  /** K-R3: set when the record opens in its list's floating window (`app-kitchen-record-window`); else the route's id. */
  readonly recordId = input<string | null>(null);
  /** K-R3: the record left its window (deleted) - the list closes the window and reloads. */
  readonly left = output<void>();
  private readonly routeId = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('id'))), { initialValue: null });
  protected readonly id = computed(() => this.recordId() ?? this.routeId());
  protected readonly detail = safeRxResource({
    params: () => this.id() ?? undefined,
    stream: ({ params }) => this.api.distribution(params),
  });
  protected readonly d = computed<MealDistributionSummary | null>(() => this.detail.value() ?? null);
  protected readonly notFound = computed(() => {
    const e = this.detail.error();
    return e instanceof HttpErrorResponse && (e.status === 404 || e.status === 400);
  });
  protected readonly recipient = computed(() => {
    const d = this.d();
    return d ? recipientText(d) : '—';
  });
  protected readonly canConfirm = computed(() => this.permissions.has(KitchenPermissions.MealDistributions.Confirm));
  protected readonly canUploadProof = computed(() => {
    const s = this.d()?.status;
    return this.canConfirm() && (s === 'Dispatched' || s === 'Delivered');
  });

  protected readonly busy = signal(false);
  protected readonly actionError = signal<string | null>(null);
  protected readonly proofError = signal<string | null>(null);
  protected readonly approveOpen = signal(false);
  protected readonly dispatchOpen = signal(false);
  protected readonly cancelOpen = signal(false);

  // ─── deliver ──────────────────────────────────────────────────────────────────────────────
  protected readonly deliverOpen = signal(false);
  protected readonly actualDate = signal('');
  protected readonly receiverName = signal('');
  protected readonly shortfallReason = signal('');
  private readonly delivered = signal<Readonly<Record<string, number | null>>>({});
  protected readonly deliverError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const d = this.d();
      if (d) this.referenceStore.resolveBeneficiaries(d.lines.map((l) => l.familyId).filter((id): id is string => !!id));
    });
    effect(() => {
      this.id();
      this.actionError.set(null);
      this.proofError.set(null);
    });
  }

  protected pill(status: string) {
    return kitchenPill('mealDistributionStatus', status);
  }

  protected kitchenName(id: string): string {
    return this.scope.kitchenScope().kitchens.find((k) => k.id === id)?.nameAr ?? this.referenceStore.kitchens().get(id)?.nameAr ?? '—';
  }

  protected familyName(id: string | null): string {
    if (!id) return '—';
    const f = this.referenceStore.beneficiaries().get(id);
    return f ? `${f.number} — ${f.fullNameAr}` : '—';
  }

  protected async run(call: Observable<unknown>, done: string): Promise<void> {
    this.busy.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(call);
      this.toast.show(done, 'success');
      this.detail.reload();
    } catch (e) {
      this.actionError.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تنفيذ الإجراء.');
    } finally {
      this.busy.set(false);
    }
  }

  protected startDeliver(d: MealDistributionSummary): void {
    this.actualDate.set(this.today);
    this.receiverName.set('');
    this.shortfallReason.set('');
    this.delivered.set(Object.fromEntries(d.lines.map((l) => [l.id, l.dispatched])));
    this.deliverError.set(null);
    this.deliverOpen.set(true);
  }

  protected deliveredOf(l: MealDistributionLineItem): number | null {
    return this.delivered()[l.id] ?? null;
  }

  protected setDelivered(lineId: string, value: string | number | null): void {
    const n = value === null || value === '' ? null : Number(value);
    this.delivered.update((v) => ({ ...v, [lineId]: n !== null && Number.isFinite(n) ? n : null }));
  }

  protected isShort(d: MealDistributionSummary): boolean {
    return d.lines.some((l) => (this.delivered()[l.id] ?? 0) < l.dispatched);
  }

  protected async deliver(d: MealDistributionSummary): Promise<void> {
    const lines: DeliveredLine[] = [];
    for (const l of d.lines) {
      const q = this.delivered()[l.id];
      if (q === null || q === undefined || !Number.isInteger(q) || q < 0 || q > l.dispatched) {
        this.deliverError.set(`الحصص المسلّمة من «${l.mealNameAr ?? '—'}» عدد صحيح بين 0 والمصروف.`);
        return;
      }
      lines.push({ lineId: l.id, delivered: q });
    }
    const short = this.isShort(d);
    if (short && !this.shortfallReason().trim()) {
      this.deliverError.set('اكتب سبب النقص.');
      return;
    }
    this.busy.set(true);
    this.deliverError.set(null);
    try {
      await firstValueFrom(
        this.api.deliver(d.id, {
          actualDate: this.actualDate() || null,
          receiverName: this.receiverName().trim() || null,
          lines,
          shortfallReason: short ? this.shortfallReason().trim() : null,
        }),
      );
      this.toast.show('سُجّل التسليم.', 'success');
      this.deliverOpen.set(false);
      this.detail.reload();
    } catch (e) {
      this.deliverError.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تسجيل التسليم.');
    } finally {
      this.busy.set(false);
    }
  }

  // ─── proof (MD-8) ─────────────────────────────────────────────────────────────────────────
  protected async uploadProof(file: File): Promise<void> {
    const d = this.d();
    if (!d) return;
    this.busy.set(true);
    this.proofError.set(null);
    try {
      await firstValueFrom(this.api.uploadProof(d.id, file));
      this.toast.show('أُرفق إثبات التسليم.', 'success');
      this.detail.reload();
    } catch (e) {
      this.proofError.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر رفع الإثبات.');
    } finally {
      this.busy.set(false);
    }
  }

  protected async downloadProof(d: MealDistributionSummary): Promise<void> {
    this.proofError.set(null);
    try {
      const blob = await firstValueFrom(this.api.proof(d.id));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = d.proofFileName ?? 'proof';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      const parsed = await withParsedBlobError(e);
      this.proofError.set(parsed instanceof HttpErrorResponse ? this.errors.messageFor(parsed) : 'تعذّر تنزيل الإثبات.');
    }
  }

  protected onDeleted(): void {
    if (this.recordId()) {
      this.left.emit();
      return;
    }
    void this.router.navigate([LIST], { queryParams: { tab: 'distributions' } });
  }
}
