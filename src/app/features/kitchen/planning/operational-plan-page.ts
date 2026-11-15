import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map, of, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenPlanningApiService } from '@data/kitchen/kitchen-planning-api.service';
import { SeasonsApiService } from '@data/kitchen/seasons-api.service';
import type {
  OperationalPlanDetail,
  PlanHistoryItem,
  PlanLineItem,
} from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsKpiRow, KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { kitchenPill } from '../shared/kitchen-pill';
import { count, historyAction, historyNote, percent } from './plan-text';

const LINE_COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'البند' },
  { key: 'date', label: 'التاريخ المخطط' },
  { key: 'planned', label: 'الحصص المخططة' },
  { key: 'produced', label: 'المنتج' },
  { key: 'status', label: 'الحالة' },
];

interface EditForm {
  readonly nameAr: string;
  readonly plannedQty: number | null;
  readonly fromDate: string;
  readonly toDate: string;
  readonly description: string;
}

/**
 * KW2 (BRD §7, §8.1, §8.3): one operational plan (`/kitchen/operational-plans/:id`) — its §8.1 figures (the API's), its
 * linked lines, its history. Actions are permission AND state: «تعديل» (`Plans.Update`; Draft / Approved, and while
 * InProgress the name, dates and description only - OP-6), «اعتماد» (`Plans.Approve`, Draft), «إلغاء» with a reason
 * (`Plans.Approve`, not Completed / Closed / Cancelled - OP-8), «سبب الفائت» (`Plans.Update`, Closed or Cancelled with a
 * missed quantity - §8.3, optional). Delete through the kitchen delete dialog (kind `operationalPlan`; its lines stay,
 * unplanned - OP-9).
 */
@Component({
  selector: 'app-kitchen-operational-plan-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsCard,
    AmsDate,
    AmsDialog,
    AmsField,
    AmsIcon,
    AmsKpiRow,
    AmsPill,
    AmsReasonDialog,
    AmsTable,
    AmsCellTemplateDirective,
    KitchenDeleteDialog,
  ],
  styleUrl: './kw-page.scss',
  template: `
    <nav class="crumbs" aria-label="مسار التنقل">
      <a routerLink="/kitchen/planning" [queryParams]="{ tab: 'operational' }">الخطط التشغيلية</a>
      <ams-icon name="chevronL" [size]="14" />
      <span dir="auto">{{ plan()?.number ?? 'خطة تشغيلية' }}</span>
    </nav>

    @if (loadError(); as msg) {
      <div class="missing" role="status" data-testid="kop-missing">{{ msg }}</div>
    } @else if (!plan()) {
      <div class="loading">جارٍ التحميل…</div>
    } @else {
      @let p = plan()!;
      @let st = pill(p.status);
      <header class="head" data-testid="kop-page">
        <div>
          <h1>
            <span class="code" dir="ltr">{{ p.number }}</span>
            <span>{{ p.nameAr }}</span>
            <ams-pill [variant]="st.variant">{{ st.label }}</ams-pill>
          </h1>
          <p>
            <a [routerLink]="['/kitchen/meal-plans', p.mealPlanId]">{{ p.mealNameAr ?? '—' }}</a>
            · {{ kitchenName(p.kitchenId) }} · <ams-date [value]="p.fromDate" /> –
            <ams-date [value]="p.toDate" />
          </p>
        </div>
        <div class="head__actions">
          @if (canEdit()) {
            <ams-button variant="secondary" data-testid="kop-edit" (click)="openEdit()"
              >تعديل</ams-button
            >
          }
          @if (canApprove()) {
            <ams-button
              variant="primary"
              data-testid="kop-approve"
              [disabled]="busy()"
              (click)="approve()"
              >اعتماد</ams-button
            >
          }
          @if (canSetMissed()) {
            <ams-button variant="secondary" data-testid="kop-missed" (click)="openMissed()"
              >سبب الفائت</ams-button
            >
          }
          @if (canCancel()) {
            <ams-button
              variant="secondary"
              data-testid="kop-cancel"
              [disabled]="busy()"
              (click)="cancelOpen.set(true)"
              >إلغاء الخطة</ams-button
            >
          }
          @if (canDelete()) {
            <ams-button variant="danger" data-testid="kop-delete" (click)="del.start()"
              >حذف</ams-button
            >
          }
        </div>
      </header>

      <ams-kpi-row label="أرقام الخطة" [items]="kpis()" />
      @if (p.figures.overPlan > 0) {
        <p class="note">
          تجاوز المخطط بـ {{ count(p.figures.overPlan) }} حصة — طبيعي ويظهر في التقارير.
        </p>
      }

      <ams-card heading="البيانات">
        <dl class="facts">
          <div>
            <dt>الوجبة</dt>
            <dd>{{ p.mealNameAr ?? '—' }}</dd>
          </div>
          <div>
            <dt>الفترة</dt>
            <dd><ams-date [value]="p.fromDate" /> – <ams-date [value]="p.toDate" /></dd>
          </div>
          @if (p.endedOn) {
            <div>
              <dt>انتهت في</dt>
              <dd><ams-date [value]="p.endedOn" /></dd>
            </div>
          }
          @if (p.status === 'Closed' || p.status === 'Cancelled') {
            <div>
              <dt>سبب الفائت</dt>
              <dd>
                {{
                  p.missedReason
                    ? missedReason(p.missedReason)
                    : p.status === 'Closed'
                      ? 'انتهت المدة دون تحقيق المخطط'
                      : '—'
                }}
                @if (p.missedReasonText) {
                  — {{ p.missedReasonText }}
                }
              </dd>
            </div>
          }
          @if (p.cancelReason) {
            <div>
              <dt>سبب الإلغاء</dt>
              <dd>{{ p.cancelReason }}</dd>
            </div>
          }
          <div class="span-all">
            <dt>الوصف</dt>
            <dd>{{ p.description || '—' }}</dd>
          </div>
        </dl>
      </ams-card>

      <ams-card heading="البنود المرتبطة" [subheading]="lines().length + ''">
        @if (lines().length === 0) {
          <p class="empty-note">لا بنود مرتبطة بهذه الخطة بعد.</p>
        } @else {
          <ams-table
            [columns]="lineColumns"
            [rows]="lines()"
            [rowId]="lineId"
            [cellText]="lineText"
            [customizable]="false"
            (rowClicked)="openLine($event.lineId)"
          >
            <ng-template amsCellTemplate="number" let-row
              ><span dir="ltr">{{ row.number }}</span></ng-template
            >
            <ng-template amsCellTemplate="date" let-row
              ><ams-date [value]="row.plannedDate"
            /></ng-template>
            <ng-template amsCellTemplate="status" let-row>
              @let lp = linePill(row.status);
              <ams-pill [variant]="lp.variant">{{ lp.label }}</ams-pill>
            </ng-template>
          </ams-table>
        }
      </ams-card>

      <ams-card heading="السجل">
        @if (history().length === 0) {
          <p class="empty-note">لا يوجد سجل.</p>
        } @else {
          <ul class="history">
            @for (h of history(); track $index) {
              <li>
                <b>{{ action(h) }}</b>
                @if (note(h.note); as n) {
                  · {{ n }}
                }
                <div class="when">
                  <ams-date [value]="h.atUtc" time /> · {{ employee(h.employeeId) }}
                </div>
              </li>
            }
          </ul>
        }
      </ams-card>

      <app-kitchen-delete-dialog
        #del
        kind="operationalPlan"
        [id]="p.id"
        [label]="'الخطة ' + p.number"
        (deleted)="afterDelete()"
      />
    }

    <ams-dialog
      [(open)]="editOpen"
      title="تعديل الخطة التشغيلية"
      size="md"
      saveLabel="حفظ"
      [busy]="busy()"
      testId="kop-edit-dialog"
      (saved)="saveEdit()"
    >
      <div class="formgrid">
        <ams-field
          label="اسم الخطة"
          [value]="eForm().nameAr"
          (valueChange)="patch({ nameAr: $any($event) ?? '' })"
        />
        <ams-field
          label="الكمية المخططة (حصص)"
          kind="number"
          [step]="1"
          [minValue]="1"
          [disabled]="qtyLocked()"
          [hint]="qtyLocked() ? 'الخطة قيد التنفيذ — تتغير التواريخ فقط' : ''"
          [value]="$any(eForm().plannedQty)"
          (valueChange)="patch({ plannedQty: $any($event) })"
        />
        <ams-field
          label="من"
          kind="date"
          [value]="eForm().fromDate"
          (valueChange)="patch({ fromDate: $any($event) ?? '' })"
        />
        <ams-field
          label="إلى"
          kind="date"
          [minDate]="eForm().fromDate || null"
          [value]="eForm().toDate"
          (valueChange)="patch({ toDate: $any($event) ?? '' })"
        />
        <ams-field
          class="span-all"
          label="الوصف"
          kind="textarea"
          [value]="eForm().description"
          (valueChange)="patch({ description: $any($event) ?? '' })"
        />
      </div>
      @if (formError(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-dialog>

    <ams-dialog
      [(open)]="missedOpen"
      title="سبب الفائت"
      saveLabel="حفظ"
      [busy]="busy()"
      testId="kop-missed-dialog"
      (saved)="saveMissed()"
    >
      <div class="form">
        <ams-field
          label="السبب"
          kind="select"
          emptyLabel="اختر السبب"
          [options]="missedOptions"
          [value]="missedReasonValue()"
          (valueChange)="missedReasonValue.set($any($event) ?? '')"
        />
        <ams-field
          label="تفاصيل (اختياري)"
          kind="textarea"
          [value]="missedText()"
          (valueChange)="missedText.set($any($event) ?? '')"
        />
        @if (formError(); as e) {
          <p class="inline-error" role="alert">{{ e }}</p>
        }
      </div>
    </ams-dialog>

    <ams-reason-dialog
      [(open)]="cancelOpen"
      title="إلغاء الخطة التشغيلية"
      description="ما أُنتج يبقى محسوبًا؛ الباقي يصبح فائتًا."
      fieldLabel="سبب الإلغاء"
      confirmLabel="إلغاء الخطة"
      (confirmed)="cancel($event)"
    />
  `,
})
export class OperationalPlanPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(KitchenPlanningApiService);
  private readonly reference = inject(ReferenceStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly seasons = inject(SeasonsApiService);
  protected readonly count = count;
  protected readonly lineColumns = LINE_COLUMNS;
  protected readonly action = historyAction;
  protected readonly note = historyNote;
  protected readonly missedOptions = enumOptions('kitchenMissedReason').filter(
    (o) => o.value !== 'PeriodEnded',
  );

  private readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id') ?? '')), {
    initialValue: this.route.snapshot.paramMap.get('id') ?? '',
  });
  private readonly tick = signal(0);
  private readonly res = safeRxResource({
    params: () => ({ id: this.id(), t: this.tick() }),
    stream: ({ params }) => this.api.operationalPlan(params.id),
  });
  private readonly historyRes = safeRxResource({
    params: () => ({ id: this.id(), t: this.tick() }),
    stream: ({ params }) => this.api.operationalPlanHistory(params.id),
  });
  protected readonly detail = computed<OperationalPlanDetail | null>(
    () => this.res.value() ?? null,
  );
  protected readonly plan = computed(() => this.detail()?.plan ?? null);
  protected readonly lines = computed<readonly PlanLineItem[]>(() => this.detail()?.lines ?? []);
  protected readonly history = computed<readonly PlanHistoryItem[]>(() =>
    [...(this.historyRes.value() ?? [])].reverse(),
  );
  protected readonly loadError = computed(() => {
    const e = this.res.error();
    if (!e) return null;
    return e instanceof HttpErrorResponse && [400, 403, 404].includes(e.status)
      ? 'الخطة غير موجودة أو خارج صلاحياتك.'
      : 'تعذّر تحميل الخطة.';
  });

  private readonly status = computed(() => this.plan()?.status ?? '');
  /** The API refuses every plan write once the season is closed or cancelled (409 Plan.SeasonClosed). Unknown (no
   * Seasons.View) counts as open - the server still decides. */
  private readonly seasonRes = safeRxResource({
    params: () => ({ id: this.plan()?.seasonId ?? '', can: this.permissions.has(KitchenPermissions.Seasons.View) }),
    stream: ({ params }) => (params.id && params.can ? this.seasons.get(params.id) : of(null)),
  });
  private readonly seasonOpen = computed(() => {
    const status = this.seasonRes.value()?.status;
    return !status || status === 'Planned' || status === 'Active';
  });
  protected readonly canEdit = computed(
    () =>
      this.permissions.has(KitchenPermissions.Plans.Update) &&
      this.seasonOpen() &&
      ['Draft', 'Approved', 'InProgress'].includes(this.status()),
  );
  protected readonly qtyLocked = computed(() => this.status() === 'InProgress');
  protected readonly canApprove = computed(
    () => this.permissions.has(KitchenPermissions.Plans.Approve) && this.seasonOpen() && this.status() === 'Draft',
  );
  protected readonly canCancel = computed(
    () =>
      this.permissions.has(KitchenPermissions.Plans.Approve) &&
      this.seasonOpen() &&
      !!this.status() &&
      !['Completed', 'Closed', 'Cancelled'].includes(this.status()),
  );
  protected readonly canSetMissed = computed(
    () =>
      this.permissions.has(KitchenPermissions.Plans.Update) &&
      this.seasonOpen() &&
      ['Closed', 'Cancelled'].includes(this.status()) &&
      (this.plan()?.figures.missed ?? 0) > 0,
  );
  protected readonly canDelete = computed(() =>
    KitchenDeleteDialog.allowed(this.permissions, 'operationalPlan'),
  );

  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const f = this.plan()?.figures;
    if (!f) return [];
    return [
      { key: 'planned', label: 'المخطط', value: count(f.planned) },
      { key: 'actual', label: 'الفعلي', value: count(f.actual), tone: 'accent' },
      { key: 'open', label: 'المفتوح', value: count(f.open) },
      {
        key: 'missed',
        label: 'الفائت',
        value: count(f.missed),
        tone: f.missed > 0 ? 'warn' : null,
      },
      { key: 'over', label: 'زيادة عن المخطط', value: count(f.overPlan) },
      { key: 'execution', label: 'نسبة التنفيذ', value: percent(f.executionPercent) },
    ];
  });

  constructor() {
    effect(() => {
      const ids = this.history()
        .map((h) => h.employeeId)
        .filter((x): x is string => !!x);
      if (ids.length) untracked(() => this.reference.resolveEmployeeNames(ids));
    });
  }

  protected pill(status: string) {
    return kitchenPill('kitchenPlanStatus', status);
  }

  protected linePill(status: string) {
    return kitchenPill('kitchenLineStatus', status);
  }

  protected missedReason(r: string): string {
    return enumLabel('kitchenMissedReason', r);
  }

  protected kitchenName(id: string): string {
    return this.reference.kitchens().get(id)?.nameAr ?? '—';
  }

  protected employee(id: string | null): string {
    if (!id) return 'النظام';
    return this.reference.employeeNames().get(id)?.fullNameAr ?? '—';
  }

  protected readonly lineId = (row: PlanLineItem) => row.lineId;
  protected readonly lineText = (row: PlanLineItem, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'planned':
        return count(row.plannedServings);
      case 'produced':
        return count(row.producedServings);
      case 'status':
        return this.linePill(row.status).label;
      default:
        return '';
    }
  };

  protected openLine(id: string): void {
    void this.router.navigate(['/kitchen/lines', id]);
  }

  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);

  // ─── edit ───
  protected readonly editOpen = signal(false);
  protected readonly eForm = signal<EditForm>({
    nameAr: '',
    plannedQty: null,
    fromDate: '',
    toDate: '',
    description: '',
  });

  protected patch(p: Partial<EditForm>): void {
    this.eForm.update((f) => ({ ...f, ...p }));
  }

  protected openEdit(): void {
    const p = this.plan();
    if (!p) return;
    this.eForm.set({
      nameAr: p.nameAr,
      plannedQty: p.figures.planned,
      fromDate: p.fromDate,
      toDate: p.toDate,
      description: p.description ?? '',
    });
    this.formError.set(null);
    this.editOpen.set(true);
  }

  protected async saveEdit(): Promise<void> {
    const p = this.plan();
    const f = this.eForm();
    if (!p) return;
    if (!f.nameAr.trim() || !f.plannedQty || !f.fromDate || !f.toDate) {
      this.formError.set('الاسم والكمية والفترة حقول مطلوبة.');
      return;
    }
    if (!Number.isInteger(f.plannedQty) || f.plannedQty < 1) {
      this.formError.set('الكمية المخططة عدد صحيح أكبر من صفر.');
      return;
    }
    if (f.toDate < f.fromDate) {
      this.formError.set('تاريخ النهاية في يوم البداية أو بعده.');
      return;
    }
    await this.run(
      () =>
        this.api.updateOperationalPlan(p.id, {
          nameAr: f.nameAr.trim(),
          plannedQty: f.plannedQty!,
          fromDate: f.fromDate,
          toDate: f.toDate,
          description: f.description.trim() || null,
        }),
      'حُفظت الخطة.',
      () => this.editOpen.set(false),
    );
  }

  protected async approve(): Promise<void> {
    const p = this.plan();
    if (p)
      await this.run(
        () => this.api.approveOperationalPlan(p.id),
        'اعتُمدت الخطة.',
        () => undefined,
        true,
      );
  }

  // ─── cancel ───
  protected readonly cancelOpen = signal(false);

  protected async cancel(reason: string): Promise<void> {
    const p = this.plan();
    if (p)
      await this.run(
        () => this.api.cancelOperationalPlan(p.id, reason.trim()),
        'أُلغيت الخطة.',
        () => undefined,
        true,
      );
  }

  // ─── missed reason ───
  protected readonly missedOpen = signal(false);
  protected readonly missedReasonValue = signal('');
  protected readonly missedText = signal('');

  protected openMissed(): void {
    const p = this.plan();
    this.missedReasonValue.set(
      p?.missedReason && p.missedReason !== 'PeriodEnded' ? p.missedReason : '',
    );
    this.missedText.set(p?.missedReasonText ?? '');
    this.formError.set(null);
    this.missedOpen.set(true);
  }

  protected async saveMissed(): Promise<void> {
    const p = this.plan();
    if (!p) return;
    if (!this.missedReasonValue()) {
      this.formError.set('اختر السبب.');
      return;
    }
    await this.run(
      () =>
        this.api.setMissedReason(p.id, {
          reason: this.missedReasonValue(),
          text: this.missedText().trim() || null,
        }),
      'حُفظ سبب الفائت.',
      () => this.missedOpen.set(false),
    );
  }

  protected afterDelete(): void {
    void this.router.navigate(['/kitchen/planning'], { queryParams: { tab: 'operational' } });
  }

  private async run(
    call: () => Observable<unknown>,
    ok: string,
    done: () => void,
    toastError = false,
  ): Promise<void> {
    this.busy.set(true);
    this.formError.set(null);
    try {
      await firstValueFrom(call());
      this.toast.show(ok, 'success');
      done();
      this.tick.update((t) => t + 1);
    } catch (e) {
      const text = e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
      if (toastError) this.toast.show(text, 'danger');
      else this.formError.set(text);
    } finally {
      this.busy.set(false);
    }
  }
}
