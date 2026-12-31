import { HttpErrorResponse } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DestroyRef, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { formatDateOnly, formatInstantCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { withParsedBlobError } from '@core/http/blob-error';
import { saveBlob } from '@core/http/download';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import type { MealDistributionLineItem, MealDistributionSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsTableCards } from '@ui/table/table-cards';
import { hasTabs } from '@util/apple-device';
import { enumLabel } from '@util/enum-labels';
import { RecordCalls } from '@util/record-calls';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { kitchenPill } from '../shared/kitchen-pill';
import { handOutStep } from './hand-out-step';
import { recipientText } from './recipient-text';

const PROOF_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.pdf'] as const;

/** Why a hand-out was refused, in the server's words. */
export interface HandOutRefusal {
  readonly id: string;
  readonly text: string;
}

/**
 * One hand-out (association_docs#100), the same content in its side window (`?open=<id>`) and, `inPage`, on its own page. Its
 * steps are inside it: «صرف» takes the meals from the batches, all or nothing, and a refusal stays here with the draft;
 * «تسليم» is filled as handed out, and fewer asks why, because the difference becomes waste; the delivery proof is added,
 * replaced and opened. Only cancelling and deleting open a window on top.
 */
@Component({
  selector: 'app-hand-out-window',
  imports: [AmsMenuButton, AmsTableCards, AmsButton, AmsDrawer, AmsField, AmsFileDrop, AmsLoadError, AmsLoading, AmsPill, AmsReasonDialog, AmsRecordTop, KitchenDeleteDialog, NgTemplateOutlet],
  template: `
    <ng-template #status let-d>
      <ams-pill [variant]="pill(d.status).variant">{{ pill(d.status).label }}</ams-pill>
    </ng-template>
    <ng-template #meta let-d>
      <bdi dir="ltr">{{ d.number }}</bdi> · {{ enumLabel('mealDistributionMode', d.mode) }} · {{ formatDateOnly(d.plannedDate) }}
    </ng-template>
    <ng-template #mainAction let-d>
      @switch (step()) {
        @case ('handOut') {
          <ams-button variant="primary" [disabled]="busy()" (click)="handOut(d)" data-testid="kmd-dispatch">صرف</ams-button>
        }
        @case ('deliver') {
          <ams-button variant="primary" [disabled]="busy()" (click)="deliver(d)" data-testid="kmd-deliver">تسليم</ams-button>
        }
      }
      <!-- With the main button, so on a phone the reason is beside the button that was pressed. -->
      @if (error(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </ng-template>
    <ng-template #otherActions let-d>
      @if (canCancel()) {
        <ams-button variant="secondary" [disabled]="busy()" (click)="cancelOpen.set(true)" data-testid="kmd-cancel">إلغاء الصرف</ams-button>
      }
      <ams-menu-button label="تصدير" icon="download" variant="secondary" testId="kmd-export-one" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run([d.id], $event)" />
      @if (canDelete) {
        <span class="last"><ams-button variant="danger" [disabled]="busy()" (click)="deleteDialog().start()" data-testid="kmd-delete">حذف</ams-button></span>
      }
    </ng-template>

    @if (inPage()) {
      <ams-record-top [heading]="d() ? title() : ''" backLabel="الصرف" backLink="/kitchen/meals" [backQuery]="{ tab: 'distributions' }">
        @if (d(); as d) {
          <ng-container recordStatus [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: d }" />
        }
        @if (d(); as d) {
          <span recordMeta><ng-container [ngTemplateOutlet]="meta" [ngTemplateOutletContext]="{ $implicit: d }" /></span>
        }
        @if (d(); as d) {
          <ng-container recordMain [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: d }" />
        }
        @if (d(); as d) {
          <ng-container recordActions [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: d }" />
        }
      </ams-record-top>
    }

    <ams-drawer sizeKey="hand-out" [open]="!!handOutId()" [title]="title()" [band]="true" [tallOnPhone]="true" [pageLink]="pageLink()" (closed)="closed.emit()">
      @if (d(); as d) {
        <div amsDrawerSub class="head">
          <ng-container [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: d }" />
          <span><ng-container [ngTemplateOutlet]="meta" [ngTemplateOutletContext]="{ $implicit: d }" /></span>
        </div>
      }
      <div class="record" [class.record--page]="inPage()" data-testid="hand-out-window">
        @if (d(); as d) {
          @if (refused(); as why) {
            <p class="note note--danger" role="alert" data-testid="hand-out-refused">
              <strong>حُفظ الصرف مسودة، ولم تُصرف أي وجبة.</strong>
              {{ why }}
            </p>
          }

          @if (step() === 'deliver') {
            <section aria-label="التسليم" data-testid="hand-out-deliver">
              <h2 class="section-h">التسليم</h2>
              <div class="fields">
                <ams-field label="اسم المستلم" [value]="receiverName()" (valueChange)="receiverName.set($event ?? '')" />
                <ams-field label="تاريخ التسليم" kind="date" [maxDate]="today()" [value]="actualDate()" (valueChange)="actualDate.set($event ?? '')" />
              </div>
              <ul class="rows">
                @for (l of d.lines; track l.id) {
                  <li class="row">
                    <div class="row__text">
                      <strong>{{ who(d, l) }}</strong>
                      <span class="muted">{{ d.mode === 'Bulk' ? '' : (l.mealNameAr ?? '—') + ' · ' }}المصروف {{ number(l.dispatched) }} حصة</span>
                    </div>
                    <ams-field class="row__qty" label="المسلَّم" kind="number" [minValue]="0" [maxValue]="l.dispatched" [step]="1" [value]="deliveredOf(l)" (valueChange)="setDelivered(l.id, $event)" />
                  </li>
                }
              </ul>
              @if (missing(); as n) {
                <ams-field
                  kind="textarea"
                  label="سبب النقص"
                  [hint]="'الناقص ' + number(n) + ' حصة يُسجَّل هدرًا.'"
                  [error]="reasonError()"
                  [value]="shortfallReason()"
                  (valueChange)="shortfallReason.set($event ?? ''); reasonError.set(null)"
                />
              }
            </section>
          }

          <section aria-label="الوجبات">
            <h2 class="section-h">الوجبات</h2>
            <!-- One column for who and what, whatever the kind, so the totals always sit under their own titles. -->
            <table amsCards class="lines ams-cards-phone" data-testid="hand-out-lines">
              <thead>
                <tr>
                  <th scope="col">{{ whoTitle(d) }}</th>
                  <th scope="col" class="num">المطلوب</th>
                  <th scope="col" class="num">المصروف</th>
                  <th scope="col" class="num">المسلَّم</th>
                </tr>
              </thead>
              <tbody>
                @for (l of d.lines; track l.id) {
                  <tr>
                    <th scope="row">
                      <div class="cell">
                        <strong>{{ who(d, l) }}</strong>
                        @if (d.mode !== 'Bulk') {
                          <span>{{ l.mealNameAr ?? '—' }}</span>
                        }
                        @if (l.allocations.length) {
                          <span>
                            @for (a of l.allocations; track a.batchId; let last = $last) {<bdi dir="ltr">{{ a.batchNumber ?? '—' }}</bdi>@if (l.allocations.length > 1) { ({{ number(a.qty) }})}{{ last ? '' : '، ' }}}
                          </span>
                        } @else if (waiting()) {
                          <span>{{ l.overrideBatchId ? 'دفعة محددة يدويًا' : 'من الدفعة الأقرب انتهاءً' }}</span>
                        }
                      </div>
                    </th>
                    <td class="num" data-label="المطلوب">{{ number(l.requested) }}</td>
                    <td class="num" data-label="المصروف">{{ handedOut(d, l.dispatched) }}</td>
                    <td class="num" data-label="المسلَّم">{{ number(l.delivered) }}</td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">الإجمالي</th>
                  <td class="num" data-label="المطلوب">{{ number(d.requested) }}</td>
                  <td class="num" data-label="المصروف">{{ handedOut(d, d.dispatched) }}</td>
                  <td class="num" data-label="المسلَّم">{{ number(d.delivered) }}</td>
                </tr>
              </tfoot>
            </table>
          </section>

          @if (hasProof()) {
            <section aria-label="إثبات التسليم" data-testid="hand-out-proof">
              <h2 class="section-h">إثبات التسليم</h2>
              @if (d.proofFileName; as name) {
                <div class="proof">
                  <bdi>{{ name }}</bdi>
                  <ams-button (click)="openProof(d)" data-testid="kmd-proof-open">فتح</ams-button>
                </div>
              } @else if (!canConfirm()) {
                <p class="muted">لا يوجد إثبات مرفق.</p>
              }
              @if (canConfirm()) {
                <!-- A new box after each upload: the one before still shows the file it sent. -->
                @for (n of [uploads()]; track n) {
                  <ams-file-drop
                    [label]="d.proofFileName ? 'استبدال الإثبات: صوّره أو اختر ملفًا' : 'إضافة إثبات التسليم: صوّره أو اختر ملفًا'"
                    [allowedExtensions]="proofExtensions"
                    [maxMb]="10"
                    [disabled]="busy()"
                    (fileSelected)="uploadProof(d, $event)"
                  />
                }
              }
              @if (proofError(); as e) {
                <p class="refusal" role="alert">{{ e }}</p>
              }
            </section>
          }

          <dl class="facts" data-testid="hand-out-facts">
            @for (f of facts(); track f.label) {
              <dt>{{ f.label }}</dt>
              <dd>{{ f.text }}</dd>
            }
          </dl>
        } @else if (detail.isLoading()) {
          <ams-loading />
        } @else if (notFound()) {
          <p class="note">هذا الصرف غير موجود.</p>
        } @else if (detail.error()) {
          <ams-load-error message="تعذّر تحميل الصرف." (retried)="detail.reload()" />
        }
      </div>
      @if (!inPage() && d(); as d) {
        <div amsDrawerFoot class="foot">
          <ng-container [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: d }" />
          <ng-container [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: d }" />
        </div>
      }
    </ams-drawer>

    @if (d(); as d) {
      <ams-reason-dialog [(open)]="cancelOpen" title="إلغاء الصرف" [description]="cancelText(d)" confirmLabel="إلغاء الصرف" (confirmed)="cancel(d, $event)" />
    }
    <app-kitchen-delete-dialog kind="distribution" label="الصرف" [id]="handOutId()" (deleted)="deleted.emit()" />
  `,
  styleUrl: '../shared/kitchen-records.scss',
})
export class HandOutWindow {
  private readonly api = inject(KitchenMealsOutApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  private readonly destroyed = inject(DestroyRef);

  /** EXP-K: this record as one file. */
  protected readonly exporting = injectDocumentsExport('meal-distributions', true);

  readonly handOutId = input<string | null>(null);
  /** Rendered on the hand-out's own page (inside `amsDrawerPage`). */
  readonly inPage = input(false);
  /** A hand-out refused before this window opened («حفظ وصرف», or «صرف» on its row). */
  readonly refusal = input<HandOutRefusal | null>(null);
  readonly closed = output<void>();
  /** Something was tried here: the list reads itself again. */
  readonly changed = output<void>();
  readonly deleted = output<void>();

  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly number = number;
  protected readonly today = todayCairo;
  protected readonly proofExtensions = PROOF_EXTENSIONS;
  protected readonly canDelete = KitchenDeleteDialog.allowed(this.permissions, 'distribution');
  protected readonly deleteDialog = viewChild.required(KitchenDeleteDialog);

  protected readonly detail = safeRxResource({
    params: () => this.handOutId() ?? undefined,
    stream: ({ params }) => this.api.distribution(params),
  });
  protected readonly d = computed(() => (this.detail.hasValue() ? this.detail.value() : null));
  protected readonly notFound = computed(() => {
    const e = this.detail.error();
    return e instanceof HttpErrorResponse && (e.status === 404 || e.status === 400);
  });

  protected readonly canConfirm = computed(() => this.permissions.has(KitchenPermissions.MealDistributions.Confirm));
  protected readonly step = computed(() => handOutStep(this.d()?.status, this.canConfirm()));
  /** Still a draft: nothing left the batches. */
  protected readonly waiting = computed(() => handOutStep(this.d()?.status, true) === 'handOut');
  protected readonly canCancel = computed(() => handOutStep(this.d()?.status, true) !== null && this.permissions.has(KitchenPermissions.MealDistributions.Cancel));
  protected readonly hasProof = computed(() => ['Dispatched', 'Delivered'].includes(this.d()?.status ?? '') || !!this.d()?.proofFileName);
  protected readonly pageLink = computed(() => (this.inPage() || !this.handOutId() ? null : `/kitchen/meal-distributions/${this.handOutId()}`));

  protected readonly familyName = (id: string): string | null => this.reference.beneficiaries().get(id)?.fullNameAr ?? null;
  protected readonly title = computed(() => {
    const d = this.d();
    return d ? recipientText(d, this.familyName) : 'صرف وجبات';
  });
  protected readonly facts = computed<readonly { readonly label: string; readonly text: string }[]>(() => {
    const d = this.d();
    if (!d) return [];
    const all: readonly (readonly [string, string | null])[] = [
      ['صُرف في', d.dispatchedAtUtc && formatInstantCairo(d.dispatchedAtUtc)],
      ['سُلِّم في', d.actualDate && formatDateOnly(d.actualDate)],
      ['المستلم', d.receiverName],
      ['ملاحظة', d.mode === 'Bulk' ? null : d.recipientNote],
      ['سبب النقص', d.shortfallReason],
      ['سبب الإلغاء', d.cancelReason],
    ];
    return all.flatMap(([label, text]) => (text ? [{ label, text }] : []));
  });

  private readonly calls = new RecordCalls(this.handOutId);
  protected readonly busy = this.calls.busy;
  protected readonly error = signal<string | null>(null);
  protected readonly cancelOpen = signal(false);

  constructor() {
    effect(() => {
      const d = this.d();
      if (d) this.reference.resolveBeneficiaries(d.lines.map((l) => l.familyId).filter((id): id is string => !!id));
    });
    // Another hand-out: nothing typed or refused in the one before follows it.
    effect(() => {
      this.handOutId();
      this.error.set(null);
      this.ownRefusal.set(undefined);
      this.proofError.set(null);
      this.typed.set({});
      this.receiverName.set('');
      this.actualDate.set(todayCairo());
      this.shortfallReason.set('');
      this.reasonError.set(null);
      this.cancelOpen.set(false);
    });
  }

  protected pill(status: string) {
    return kitchenPill('mealDistributionStatus', status);
  }

  protected whoTitle(d: MealDistributionSummary): string {
    return d.mode === 'Beneficiaries' ? 'الأسرة' : d.mode === 'Sponsor' ? 'الكفيل' : 'الوجبة';
  }

  /** A row's name: its receiver, or the meal when the whole hand-out has one receiver. */
  protected who(d: MealDistributionSummary, l: MealDistributionLineItem): string {
    if (d.mode === 'Beneficiaries') return (l.familyId && this.familyName(l.familyId)) || '—';
    return (d.mode === 'Sponsor' ? l.supplierNameAr : l.mealNameAr) ?? '—';
  }

  /** Nothing was handed out yet: «—», not 0. */
  protected handedOut(d: MealDistributionSummary, servings: number): string {
    return d.dispatchedAtUtc || servings > 0 ? number(servings) : '—';
  }

  /** Runs one step: what is shown is read again whatever the answer, because a lost answer may still have been done. Its refusal is
   * said only on the hand-out it is about. */
  private async run(call: Observable<unknown>, done: string, refused: (why: string) => void, failed: string): Promise<void> {
    if (this.busy()) return;
    await this.calls.run(async (here) => {
      this.error.set(null);
      try {
        await firstValueFrom(call);
        this.toast.show(done, 'success');
      } catch (e) {
        if (here()) refused(e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : failed);
      }
      if (here()) this.detail.reload();
    });
    if (!this.destroyed.destroyed) this.changed.emit();
  }

  // ─── «صرف» ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  /** What came of «صرف» pressed here; `undefined` = not pressed yet, so what the window opened with still stands. */
  private readonly ownRefusal = signal<string | null | undefined>(undefined);
  protected readonly refused = computed(() => {
    if (!this.waiting()) return null;
    const own = this.ownRefusal();
    const before = this.refusal();
    return own !== undefined ? own : before?.id === this.handOutId() ? (before?.text ?? null) : null;
  });

  protected handOut(d: MealDistributionSummary): Promise<void> {
    this.ownRefusal.set(null);
    return this.run(this.api.dispatch(d.id), 'صُرفت الوجبات. بقي التسليم.', (why) => this.ownRefusal.set(why), 'تعذّر الصرف.');
  }

  // ─── «تسليم» ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly receiverName = signal('');
  protected readonly actualDate = signal('');
  protected readonly shortfallReason = signal('');
  protected readonly reasonError = signal<string | null>(null);
  /** Only what was typed; every other row is delivered as it was handed out. */
  private readonly typed = signal<Readonly<Record<string, number | null>>>({});

  protected deliveredOf(l: MealDistributionLineItem): number | null {
    const typed = this.typed()[l.id];
    return typed === undefined ? l.dispatched : typed;
  }

  protected setDelivered(lineId: string, value: number | null): void {
    this.typed.update((t) => ({ ...t, [lineId]: value }));
  }

  /** The servings handed out and not delivered. */
  protected readonly missing = computed(() =>
    (this.d()?.lines ?? []).reduce((n, l) => {
      const delivered = this.deliveredOf(l);
      return n + (delivered === null ? 0 : Math.max(0, l.dispatched - delivered));
    }, 0),
  );

  protected async deliver(d: MealDistributionSummary): Promise<void> {
    const lines = d.lines.map((l) => ({ lineId: l.id, delivered: this.deliveredOf(l) ?? -1, most: l.dispatched }));
    if (lines.some((l) => !Number.isInteger(l.delivered) || l.delivered < 0 || l.delivered > l.most)) {
      this.error.set('المسلَّم في كل سطر عدد صحيح من صفر إلى المصروف.');
      return;
    }
    const why = this.shortfallReason().trim();
    const short = this.missing() > 0;
    if (short && !why) {
      this.error.set(null);
      this.reasonError.set('اكتب سبب النقص.');
      return;
    }
    const call = this.api.deliver(d.id, {
      actualDate: this.actualDate() || null,
      receiverName: this.receiverName().trim() || null,
      lines: lines.map(({ lineId, delivered }) => ({ lineId, delivered })),
      shortfallReason: short ? why : null,
    });
    await this.run(call, short ? 'سُجّل التسليم، والناقص هدرًا.' : 'سُجّل التسليم.', (e) => this.error.set(e), 'تعذّر تسجيل التسليم.');
  }

  // ─── «إلغاء الصرف» ───────────────────────────────────────────────────────────────────────────────────────────────────
  protected cancelText(d: MealDistributionSummary): string {
    return this.waiting() ? 'لم تُخصم أي وجبات بعد.' : `تعود ${number(d.dispatched)} حصة إلى دفعاتها، وما انتهت صلاحيته منها يُسجَّل هدرًا.`;
  }

  protected cancel(d: MealDistributionSummary, reason: string): Promise<void> {
    return this.run(this.api.cancel(d.id, reason), 'أُلغي الصرف.', (e) => this.error.set(e), 'تعذّر إلغاء الصرف.');
  }

  // ─── the delivery proof ──────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly proofError = signal<string | null>(null);
  protected readonly uploads = signal(0);

  protected async uploadProof(d: MealDistributionSummary, file: File): Promise<void> {
    this.proofError.set(null);
    await this.run(this.api.uploadProof(d.id, file), 'أُرفق إثبات التسليم.', (e) => this.proofError.set(e), 'تعذّر رفع الإثبات.');
    this.uploads.update((n) => n + 1);
  }

  /** Opens the file in a tab of its own (made with the click, or the browser blocks it); with no tab, as in the app on an iPhone's home screen, it is saved. */
  protected async openProof(d: MealDistributionSummary): Promise<void> {
    this.proofError.set(null);
    const here = this.calls.watch();
    const tab = hasTabs() ? window.open('', '_blank') : null;
    try {
      const blob = await firstValueFrom(this.api.proof(d.id));
      if (!tab) {
        saveBlob(blob, d.proofFileName ?? 'proof');
        return;
      }
      const url = URL.createObjectURL(blob);
      tab.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      tab?.close();
      const parsed = await withParsedBlobError(e);
      if (here()) this.proofError.set(parsed instanceof HttpErrorResponse ? this.errors.messageFor(parsed) : 'تعذّر فتح الإثبات.');
    }
  }
}
