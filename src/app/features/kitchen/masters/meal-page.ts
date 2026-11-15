import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number as formatNumber } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import type { MealDetail, RecipeVersionSummary } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';

const VERSION_COLUMNS: readonly TableColumn[] = [
  { key: 'code', label: 'الكود' },
  { key: 'name', label: 'الوصفة' },
  { key: 'version', label: 'النسخة' },
  { key: 'mode', label: 'النوع' },
  { key: 'yield', label: 'حجم الدفعة' },
  { key: 'ingredients', label: 'المكونات' },
  { key: 'state', label: 'الحالة' },
];

interface MealForm {
  readonly nameAr: string;
  readonly categoryId: string;
  readonly unitLabel: string;
  readonly shelfLife: number | null;
  readonly shelfLifeUnit: string;
  readonly description: string;
}

interface VersionForm {
  readonly nameAr: string;
  readonly mode: string;
  readonly yieldServings: number | null;
  readonly copyFromVersionId: string;
}

/**
 * KW1 (BRD §4.2–4.3): one meal (`/kitchen/masters/meals/:id`, `GET /api/kitchen/meals/{id}`) — its data (edit
 * `Kitchen.Meals.Update`, activate `Kitchen.Meals.ChangeStatus`) and its recipe versions (RC-1: Per Meal / Per Batch, one
 * current). «نسخة جديدة» creates a version (optionally a copy of another - RC-4, the way to change a frozen one) and opens
 * it. Delete through the kitchen delete dialog (kind `meal`, `Kitchen.Meals.Delete`).
 */
@Component({
  selector: 'app-kitchen-meal-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsCard,
    AmsDate,
    AmsDialog,
    AmsField,
    AmsIcon,
    AmsPill,
    AmsTable,
    AmsCellTemplateDirective,
    KitchenDeleteDialog,
  ],
  styleUrl: './kw-page.scss',
  template: `
    <nav class="crumbs" aria-label="مسار التنقل">
      <a routerLink="/kitchen/masters" [queryParams]="{ tab: 'meals' }">الوجبات والوصفات</a>
      <ams-icon name="chevronL" [size]="14" />
      <span>{{ meal()?.nameAr ?? 'وجبة' }}</span>
    </nav>

    @if (loadError(); as msg) {
      <div class="missing" role="status" data-testid="kmeal-missing">{{ msg }}</div>
    } @else if (!meal()) {
      <div class="loading">جارٍ التحميل…</div>
    } @else {
      @let m = meal()!;
      <header class="head" data-testid="kmeal-page">
        <div>
          <h1>
            <span class="code" dir="ltr">{{ m.code }}</span>
            <span>{{ m.nameAr }}</span>
            <ams-pill [variant]="m.isActive ? 'success' : 'archived'">{{
              m.isActive ? 'نشطة' : 'غير نشطة'
            }}</ams-pill>
          </h1>
          @if (!m.isActive) {
            <p>الوجبة غير النشطة لا تُخطط ولا تُطلب؛ دفعاتها الموجودة تُصرف أو تُهدر كالمعتاد.</p>
          }
        </div>
        <div class="head__actions">
          @if (canUpdate()) {
            <ams-button variant="secondary" data-testid="kmeal-edit" (click)="openEdit()"
              >تعديل</ams-button
            >
          }
          @if (canChangeStatus()) {
            <ams-button variant="secondary" [disabled]="busy()" (click)="toggleActive()">{{
              m.isActive ? 'إلغاء التفعيل' : 'تفعيل'
            }}</ams-button>
          }
          @if (canDelete()) {
            <ams-button variant="danger" data-testid="kmeal-delete" (click)="del.start()"
              >حذف</ams-button
            >
          }
        </div>
      </header>

      <ams-card heading="البيانات">
        <dl class="facts">
          <div>
            <dt>التصنيف</dt>
            <dd>{{ m.categoryNameAr ?? '—' }}</dd>
          </div>
          <div>
            <dt>الوحدة</dt>
            <dd>{{ m.unitLabel || '—' }}</dd>
          </div>
          <div>
            <dt>الصلاحية</dt>
            <dd>{{ formatNumber(m.shelfLife) }} {{ shelfUnit(m.shelfLifeUnit) }}</dd>
          </div>
          <div>
            <dt>الوصفة الحالية</dt>
            <dd>
              <span dir="ltr">{{ m.currentVersionCode ?? '—' }}</span>
            </dd>
          </div>
          <div class="span-all">
            <dt>الوصف</dt>
            <dd>{{ m.description || '—' }}</dd>
          </div>
        </dl>
      </ams-card>

      <ams-card heading="نسخ الوصفة" [subheading]="versions().length + ''">
        <div class="card-actions">
          <p class="note">
            نسخة واحدة حالية تُستخدم في البنود الجديدة. النسخة المستخدمة في بند تُجمَّد؛ لتغييرها
            أنشئ نسخة جديدة منها.
          </p>
          @if (canUpdate()) {
            <ams-button size="sm" data-testid="kversion-new" (click)="openVersion(null)"
              >+ نسخة جديدة</ams-button
            >
          }
        </div>
        @if (versions().length === 0) {
          <p class="empty-note">لا توجد وصفات لهذه الوجبة بعد.</p>
        } @else {
          <ams-table
            [columns]="versionColumns"
            [rows]="versions()"
            [rowId]="versionId"
            [cellText]="versionText"
            [customizable]="false"
            (rowClicked)="openVersionPage($event.id)"
          >
            <ng-template amsCellTemplate="code" let-row
              ><span dir="ltr">{{ row.code }}</span></ng-template
            >
            <ng-template amsCellTemplate="state" let-row>
              <span class="actions">
                @if (row.isCurrent) {
                  <ams-pill variant="success">حالية</ams-pill>
                }
                @if (row.isFrozen) {
                  <ams-pill variant="info">مجمّدة</ams-pill>
                  @if (row.frozenAtUtc) {
                    <ams-date [value]="row.frozenAtUtc" time />
                  }
                } @else {
                  <ams-pill variant="neutral">قابلة للتعديل</ams-pill>
                }
              </span>
            </ng-template>
          </ams-table>
        }
      </ams-card>

      <app-kitchen-delete-dialog
        #del
        kind="meal"
        [id]="m.id"
        [label]="'الوجبة ' + m.nameAr"
        (deleted)="afterDelete()"
      />
    }

    <ams-dialog
      [(open)]="editOpen"
      title="تعديل الوجبة"
      size="md"
      saveLabel="حفظ"
      [busy]="busy()"
      testId="kmeal-edit-dialog"
      (saved)="saveEdit()"
    >
      <div class="formgrid">
        <ams-field
          label="اسم الوجبة"
          [value]="form().nameAr"
          (valueChange)="patch({ nameAr: $any($event) ?? '' })"
        />
        <ams-field
          label="التصنيف"
          kind="select"
          [optional]="true"
          emptyLabel="بلا تصنيف"
          [options]="categoryOptions()"
          [value]="form().categoryId"
          (valueChange)="patch({ categoryId: $any($event) ?? '' })"
        />
        <ams-field
          label="الوحدة"
          [value]="form().unitLabel"
          (valueChange)="patch({ unitLabel: $any($event) ?? '' })"
        />
        <ams-field
          label="مدة الصلاحية"
          kind="number"
          [step]="1"
          [minValue]="1"
          [value]="$any(form().shelfLife)"
          (valueChange)="patch({ shelfLife: $any($event) })"
        />
        <ams-field
          label="وحدة الصلاحية"
          kind="select"
          [options]="shelfLifeUnits"
          [value]="form().shelfLifeUnit"
          (valueChange)="patch({ shelfLifeUnit: $any($event) ?? 'Hours' })"
        />
        <ams-field
          class="span-all"
          label="الوصف"
          kind="textarea"
          [value]="form().description"
          (valueChange)="patch({ description: $any($event) ?? '' })"
        />
      </div>
      @if (formError(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-dialog>

    <ams-dialog
      [(open)]="versionOpen"
      title="نسخة وصفة جديدة"
      size="md"
      saveLabel="إنشاء النسخة"
      [busy]="busy()"
      testId="kversion-create"
      (saved)="createVersion()"
    >
      <div class="formgrid">
        <ams-field
          label="اسم الوصفة"
          [value]="vForm().nameAr"
          (valueChange)="patchV({ nameAr: $any($event) ?? '' })"
        />
        <ams-field
          label="النوع"
          kind="select"
          [options]="modeOptions"
          [value]="vForm().mode"
          (valueChange)="patchV({ mode: $any($event) ?? 'PerMeal' })"
        />
        @if (vForm().mode === 'PerBatch') {
          <ams-field
            label="حجم الدفعة (حصص)"
            kind="number"
            [step]="1"
            [minValue]="1"
            [value]="$any(vForm().yieldServings)"
            (valueChange)="patchV({ yieldServings: $any($event) })"
          />
        }
        <ams-field
          label="نسخ المكونات من"
          kind="select"
          [optional]="true"
          emptyLabel="لا شيء — نسخة فارغة"
          [options]="copyOptions()"
          [value]="vForm().copyFromVersionId"
          (valueChange)="patchV({ copyFromVersionId: $any($event) ?? '' })"
        />
      </div>
      <p class="note">
        لكل حصة: الكمية × عدد الحصص. لكل دفعة: الكمية × عدد الدفعات (الحصص ÷ حجم الدفعة مقربًا
        لأعلى). النسخ لا يعيد حساب الكميات عند تغيير النوع.
      </p>
      @if (formError(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-dialog>
  `,
  styles: `
    .card-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--s3);
      margin-bottom: var(--s3);
    }
  `,
})
export class MealPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(KitchenMastersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly formatNumber = formatNumber;
  protected readonly versionColumns = VERSION_COLUMNS;
  protected readonly shelfLifeUnits = enumOptions('shelfLifeUnit');
  protected readonly modeOptions = enumOptions('recipeMode');

  protected readonly canUpdate = computed(() =>
    this.permissions.has(KitchenPermissions.Meals.Update),
  );
  protected readonly canChangeStatus = computed(() =>
    this.permissions.has(KitchenPermissions.Meals.ChangeStatus),
  );
  protected readonly canDelete = computed(() =>
    KitchenDeleteDialog.allowed(this.permissions, 'meal'),
  );

  private readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id') ?? '')), {
    initialValue: this.route.snapshot.paramMap.get('id') ?? '',
  });
  private readonly res = safeRxResource({
    params: () => ({ id: this.id() }),
    stream: ({ params }) => this.api.meal(params.id),
  });
  protected readonly detail = computed<MealDetail | null>(() => this.res.value() ?? null);
  protected readonly meal = computed(() => this.detail()?.meal ?? null);
  protected readonly versions = computed<readonly RecipeVersionSummary[]>(() =>
    [...(this.detail()?.versions ?? [])].sort((a, b) => b.version - a.version),
  );
  protected readonly loadError = computed(() => {
    const e = this.res.error();
    if (!e) return null;
    return e instanceof HttpErrorResponse && [400, 403, 404].includes(e.status)
      ? 'الوجبة غير موجودة أو خارج صلاحياتك.'
      : 'تعذّر تحميل الوجبة.';
  });

  private readonly categoriesRes = safeRxResource({ stream: () => this.api.categories(true) });
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => {
    const current = this.meal()?.categoryId;
    return (this.categoriesRes.value() ?? [])
      .filter((c) => c.isActive || c.id === current)
      .map((c) => ({ value: c.id, label: c.nameAr }));
  });
  protected readonly copyOptions = computed<readonly FieldOption[]>(() =>
    this.versions().map((v) => ({
      value: v.id,
      label: `${v.code} — ${v.nameAr} (${formatNumber(v.ingredientCount)} مكوّن)`,
    })),
  );

  protected shelfUnit(u: string): string {
    return enumLabel('shelfLifeUnit', u);
  }

  protected readonly versionId = (row: RecipeVersionSummary) => row.id;
  protected readonly versionText = (row: RecipeVersionSummary, key: string): string => {
    switch (key) {
      case 'code':
        return row.code;
      case 'name':
        return row.nameAr;
      case 'version':
        return String(row.version);
      case 'mode':
        return enumLabel('recipeMode', row.mode);
      case 'yield':
        return row.mode === 'PerBatch' ? `${formatNumber(row.yieldServings)} حصة` : '—';
      case 'ingredients':
        return formatNumber(row.ingredientCount);
      case 'state':
        return [row.isCurrent ? 'حالية' : '', row.isFrozen ? 'مجمّدة' : 'قابلة للتعديل']
          .filter(Boolean)
          .join('، ');
      default:
        return '';
    }
  };

  protected openVersionPage(id: string): void {
    void this.router.navigate(['/kitchen/recipe-versions', id]);
  }

  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);

  // ─── edit ───
  protected readonly editOpen = signal(false);
  protected readonly form = signal<MealForm>({
    nameAr: '',
    categoryId: '',
    unitLabel: '',
    shelfLife: null,
    shelfLifeUnit: 'Hours',
    description: '',
  });

  protected patch(p: Partial<MealForm>): void {
    this.form.update((f) => ({ ...f, ...p }));
  }

  protected openEdit(): void {
    const m = this.meal();
    if (!m) return;
    this.form.set({
      nameAr: m.nameAr,
      categoryId: m.categoryId ?? '',
      unitLabel: m.unitLabel ?? '',
      shelfLife: m.shelfLife,
      shelfLifeUnit: m.shelfLifeUnit,
      description: m.description ?? '',
    });
    this.formError.set(null);
    this.editOpen.set(true);
  }

  protected async saveEdit(): Promise<void> {
    const m = this.meal();
    const f = this.form();
    if (!m) return;
    if (
      !f.nameAr.trim() ||
      !f.unitLabel.trim() ||
      !f.shelfLife ||
      !Number.isInteger(f.shelfLife) ||
      f.shelfLife <= 0
    ) {
      this.formError.set('الاسم والوحدة ومدة الصلاحية (عدد صحيح أكبر من صفر) حقول مطلوبة.');
      return;
    }
    await this.run(
      () =>
        this.api.updateMeal(m.id, {
          nameAr: f.nameAr.trim(),
          categoryId: f.categoryId || null,
          unitLabel: f.unitLabel.trim(),
          shelfLife: f.shelfLife!,
          shelfLifeUnit: f.shelfLifeUnit,
          description: f.description.trim() || null,
        }),
      'حُفظت الوجبة.',
      () => this.editOpen.set(false),
    );
  }

  protected async toggleActive(): Promise<void> {
    const m = this.meal();
    if (!m) return;
    this.formError.set(null);
    await this.run(
      () => this.api.setMealActive(m.id, !m.isActive),
      m.isActive ? 'أُلغي تفعيل الوجبة.' : 'فُعّلت الوجبة.',
      () => undefined,
      true,
    );
  }

  // ─── new version ───
  protected readonly versionOpen = signal(false);
  protected readonly vForm = signal<VersionForm>({
    nameAr: '',
    mode: 'PerMeal',
    yieldServings: null,
    copyFromVersionId: '',
  });

  protected patchV(p: Partial<VersionForm>): void {
    this.vForm.update((f) => ({ ...f, ...p }));
  }

  protected openVersion(from: RecipeVersionSummary | null): void {
    const current = this.versions().find((v) => v.isCurrent) ?? null;
    const src = from ?? current;
    this.vForm.set({
      nameAr: src?.nameAr ?? this.meal()?.nameAr ?? '',
      mode: src?.mode ?? 'PerMeal',
      yieldServings: src?.mode === 'PerBatch' ? src.yieldServings : null,
      copyFromVersionId: src?.id ?? '',
    });
    this.formError.set(null);
    this.versionOpen.set(true);
  }

  protected async createVersion(): Promise<void> {
    const m = this.meal();
    const f = this.vForm();
    if (!m) return;
    if (!f.nameAr.trim()) {
      this.formError.set('اسم الوصفة مطلوب.');
      return;
    }
    const perBatch = f.mode === 'PerBatch';
    if (
      perBatch &&
      (!f.yieldServings || !Number.isInteger(f.yieldServings) || f.yieldServings < 1)
    ) {
      this.formError.set('حجم الدفعة عدد صحيح أكبر من صفر.');
      return;
    }
    this.busy.set(true);
    this.formError.set(null);
    try {
      const { id } = await firstValueFrom(
        this.api.createVersion(m.id, {
          nameAr: f.nameAr.trim(),
          mode: f.mode,
          yieldServings: perBatch ? f.yieldServings! : 1,
          copyFromVersionId: f.copyFromVersionId || null,
        }),
      );
      this.toast.show('أُنشئت النسخة.', 'success');
      this.versionOpen.set(false);
      this.openVersionPage(id);
    } catch (e) {
      this.formError.set(this.text(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected afterDelete(): void {
    void this.router.navigate(['/kitchen/masters'], { queryParams: { tab: 'meals' } });
  }

  private async run(
    call: () => ReturnType<KitchenMastersApiService['setMealActive']>,
    ok: string,
    done: () => void,
    toastError = false,
  ): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(call());
      this.toast.show(ok, 'success');
      done();
      this.res.reload();
    } catch (e) {
      if (toastError) this.toast.show(this.text(e), 'danger');
      else this.formError.set(this.text(e));
    } finally {
      this.busy.set(false);
    }
  }

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
  }
}
