import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import type { MealSummary, RecipeVersionSummary } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import type { FieldOption } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { useTypedWork } from '@ui/overlay/typed-work';
import { enumLabel } from '@util/enum-labels';
import { RecordCalls } from '@util/record-calls';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { MealFields, type MealForm, mealFormOf, mealRequest } from './meal-fields';
import { MealRecipe } from './meal-recipe';

/** Where a refusal is shown: beside the button that was pressed. */
type Place = 'main' | 'recipe' | 'data';

/**
 * One meal (association_docs#95), the same content in its side window (`?open=<id>`) and, `inPage`, on its own page: its
 * recipe versions, then its data. A version has no page of its own; the one on screen is in the address (`?version=<id>`),
 * and with none, or one of another meal, it is the current version.
 * A version that is not frozen is edited in its rows (`MealRecipe`); a frozen one says why it cannot be, and «نسخة جديدة»
 * copies it. Only deleting, and leaving with something unsaved, open a window on top.
 */
@Component({
  selector: 'app-meal-window',
  imports: [
    AmsButton, AmsDrawer, AmsLeaveConfirm, AmsLoadError, AmsLoading, AmsPill, AmsRecordTop, AmsSegmented, KitchenDeleteDialog, MealFields, MealRecipe, NgTemplateOutlet,
  ],
  template: `
    <ng-template #status let-m>
      <ams-pill [variant]="m.isActive ? 'success' : 'archived'">{{ m.isActive ? 'نشطة' : 'موقوفة' }}</ams-pill>
    </ng-template>
    <ng-template #meta let-m><bdi dir="ltr">{{ m.code }}</bdi>{{ m.categoryNameAr ? ' · ' + m.categoryNameAr : '' }}</ng-template>
    <!-- One main button at a time: the data being edited and the question about freezing take its place. -->
    <ng-template #mainAction let-m>
      @if (form(); as f) {
        <ams-button variant="primary" [disabled]="working()" (click)="saveData(m, f)" data-testid="kmeal-save">حفظ البيانات</ams-button>
        <ams-button [disabled]="working()" (click)="cancelData()">إلغاء</ams-button>
      } @else if (freezing() && active(); as v) {
        <ams-button variant="primary" [disabled]="working()" (click)="freeze(v)" data-testid="kversion-freeze-confirm">تأكيد التجميد</ams-button>
        <ams-button [disabled]="working()" (click)="freezing.set(false)">رجوع</ams-button>
      } @else if (canUpdate()) {
        @if (active(); as v) {
          @if (v.isFrozen) {
            <ams-button variant="primary" [disabled]="working()" (click)="copy(m, v, 'main')" data-testid="kversion-copy">نسخة جديدة</ams-button>
          } @else {
            <ams-button variant="primary" [disabled]="working() || !recipe()?.dirty()" (click)="save()" data-testid="kversion-save">حفظ الوصفة</ams-button>
          }
          @if (!v.isCurrent) {
            <ams-button variant="secondary" [disabled]="working() || !v.ingredientCount" (click)="activate(v)" data-testid="kversion-activate">جعلها الحالية</ams-button>
          }
        } @else {
          <ams-button variant="primary" [disabled]="working()" (click)="copy(m, null, 'main')" data-testid="kversion-new">إضافة وصفة</ams-button>
        }
      }
      <!-- With the main button, so on a phone the reason is beside the button that was pressed. -->
      @if (refusalAt('main') ?? recipe()?.error(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </ng-template>
    <ng-template #otherActions let-m>
      <!-- While a step is in hand, its «إلغاء» or «رجوع» is the last button. -->
      @if (!form() && !freezing()) {
        @if (canChangeStatus()) {
          <ams-button variant="ghost" [disabled]="working()" (click)="toggleActive(m)" data-testid="kmeal-active">{{ m.isActive ? 'إيقاف الوجبة' : 'تفعيل الوجبة' }}</ams-button>
        }
        @if (canDelete) {
          <span class="last"><ams-button variant="danger" [disabled]="working()" (click)="mealDelete.start()" data-testid="kmeal-delete">حذف الوجبة</ams-button></span>
        }
      }
    </ng-template>

    @if (inPage()) {
      <ams-record-top [heading]="m()?.nameAr ?? ''" backLabel="الوجبات والوصفات" backLink="/kitchen/production" [backQuery]="{ tab: 'meals' }">
        @if (m(); as m) {
          <ng-container recordStatus [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: m }" />
        }
        @if (m(); as m) {
          <span recordMeta><ng-container [ngTemplateOutlet]="meta" [ngTemplateOutletContext]="{ $implicit: m }" /></span>
        }
        @if (m(); as m) {
          <ng-container recordMain [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: m }" />
        }
        @if (m(); as m) {
          <ng-container recordActions [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: m }" />
        }
      </ams-record-top>
    }

    <ams-drawer sizeKey="meal" [open]="!!mealId()" [title]="m()?.nameAr ?? 'وجبة'" [band]="true" [tallOnPhone]="true" [pageLink]="pageLink()" (closed)="close()">
      @if (m(); as m) {
        <div amsDrawerSub class="head">
          <ng-container [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: m }" />
          <span><ng-container [ngTemplateOutlet]="meta" [ngTemplateOutletContext]="{ $implicit: m }" /></span>
        </div>
      }
      <div class="record" [class.record--page]="inPage()" data-testid="kmeal-window">
        @if (m(); as m) {
          @if (!m.isActive) {
            <p class="note">الوجبة الموقوفة لا تُخطط ولا تُطلب؛ دفعاتها الموجودة تُصرف أو تُهدر كالمعتاد.</p>
          }

          <section aria-label="الوصفة" data-testid="recipe">
            <h2 class="section-h">الوصفة</h2>
            @if (active(); as v) {
              <!-- Drawn again when the person stays on this version: the choice goes back to it. -->
              @for (n of [stays()]; track n) {
                <ams-segmented label="نسخ الوصفة" [options]="versionOptions()" [value]="v.id" (valueChange)="pickVersion($event)" />
              }
              <p class="muted">
                <bdi dir="ltr">{{ v.code }}</bdi> · {{ v.nameAr }} · {{ v.mode === 'PerBatch' ? 'لكل دفعة من ' + number(v.yieldServings) + ' حصة' : enumLabel('recipeMode', v.mode) }}
              </p>
              @if (v.isFrozen) {
                <p class="note" data-testid="recipe-frozen">
                  <strong>هذه النسخة مجمّدة{{ v.frozenAtUtc ? ' منذ ' + formatInstantCairo(v.frozenAtUtc) : '' }}، فلا تُعدَّل.</strong>
                  استُخدمت في بند إنتاج أو جُمّدت يدويًا، والبنود تبقى على النسخة التي استخدمتها.
                  @if (canUpdate()) {
                    لتغيير الوصفة أنشئ نسخة جديدة منها.
                  }
                </p>
              } @else if (canUpdate() && !v.ingredientCount) {
                <p class="note">أضف الأصناف أولًا: لا تُجعل حالية ولا تُجمَّد نسخة بلا أصناف.</p>
              }
              @if (!v.isCurrent) {
                <p class="muted">{{ current() ? 'البنود الجديدة تأخذ النسخة ' + current()!.version + '.' : 'لا نسخة حالية لهذه الوجبة، فلا يُنشأ لها بند إنتاج.' }}</p>
              }
              <app-meal-recipe [version]="v" [editable]="canUpdate() && !v.isFrozen" [canSeeCost]="canSeeCost()" (saved)="afterSave()" />

              @if (freezing()) {
                <div class="note note--accent" role="group" aria-label="تجميد النسخة" data-testid="recipe-freeze">
                  <strong>لا تتغير بعد التجميد.</strong>
                  أي تعديل لاحق يكون بنسخة جديدة منها.
                </div>
              } @else {
                <div class="actions">
                  @if (canUpdate() && !v.isFrozen) {
                    <ams-button [disabled]="working()" (click)="copy(m, v, 'recipe')" data-testid="kversion-copy">نسخة جديدة</ams-button>
                    <ams-button [disabled]="working() || !v.ingredientCount" (click)="askFreeze()" data-testid="kversion-freeze">تجميد</ams-button>
                  }
                  @if (canDelete) {
                    <ams-button variant="danger" [disabled]="working()" (click)="versionDelete.start()" data-testid="kversion-delete">حذف النسخة</ams-button>
                  }
                </div>
              }
              @if (refusalAt('recipe'); as e) {
                <p class="refusal" role="alert">{{ e }}</p>
              }
            } @else {
              <p class="note">لا وصفة لهذه الوجبة بعد، فلا يُنشأ لها بند إنتاج.</p>
            }
          </section>

          <section aria-label="بيانات الوجبة" data-testid="meal-data">
            <div class="section-head">
              <h2 class="section-h">بيانات الوجبة</h2>
              @if (canUpdate() && !form()) {
                <ams-button (click)="form.set(formOf(m))" data-testid="kmeal-edit">تعديل البيانات</ams-button>
              }
            </div>
            @if (form(); as f) {
              <app-meal-fields part="main" [form]="f" (formChange)="form.set($event)" />
              <app-meal-fields part="more" [form]="f" (formChange)="form.set($event)" [categories]="categoryOptions()" />
              @if (refusalAt('data'); as e) {
                <p class="refusal" role="alert">{{ e }}</p>
              }
            } @else {
              <dl class="facts" data-testid="meal-facts">
                <dt>التصنيف</dt>
                <dd>{{ m.categoryNameAr ?? '—' }}</dd>
                <dt>الوحدة</dt>
                <dd>{{ m.unitLabel || '—' }}</dd>
                <dt>تصلح</dt>
                <dd>{{ number(m.shelfLife) }} {{ enumLabel('shelfLifeUnit', m.shelfLifeUnit) }}</dd>
                <dt>الوصف</dt>
                <dd>{{ m.description || '—' }}</dd>
              </dl>
            }
          </section>
        } @else if (detail.isLoading()) {
          <ams-loading />
        } @else if (notFound()) {
          <p class="note">هذه الوجبة غير موجودة.</p>
        } @else if (detail.error()) {
          <ams-load-error message="تعذّر تحميل الوجبة." (retried)="detail.reload()" />
        }
      </div>
      @if (!inPage() && m(); as m) {
        <div amsDrawerFoot class="foot">
          <ng-container [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: m }" />
          <ng-container [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: m }" />
        </div>
      }
    </ams-drawer>

    <app-kitchen-delete-dialog #mealDelete kind="meal" [label]="'الوجبة ' + (m()?.nameAr ?? '')" [id]="mealId()" (deleted)="afterMealDelete()" />
    <app-kitchen-delete-dialog #versionDelete kind="recipeVersion" [label]="'النسخة ' + (active()?.version ?? '')" [id]="active()?.id ?? null" (deleted)="afterVersionDelete()" />
    <ams-leave-confirm />
  `,
  styleUrl: './meal.scss',
})
export class MealWindow {
  private readonly api = inject(KitchenMastersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly versionParam = drawerParam('version');
  private readonly destroyed = inject(DestroyRef);

  readonly mealId = input<string | null>(null);
  /** Rendered on the meal's own page (inside `amsDrawerPage`). */
  readonly inPage = input(false);
  readonly closed = output<void>();
  /** Something was tried here: the list reads itself again. */
  readonly changed = output<void>();
  readonly deleted = output<void>();

  protected readonly enumLabel = enumLabel;
  protected readonly number = number;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly formOf = mealFormOf;

  protected readonly canUpdate = computed(() => this.permissions.has(KitchenPermissions.Meals.Update));
  protected readonly canChangeStatus = computed(() => this.permissions.has(KitchenPermissions.Meals.ChangeStatus));
  protected readonly canSeeCost = computed(() => this.permissions.has(KitchenPermissions.Costing.View));
  /** One permission deletes a meal and a version. */
  protected readonly canDelete = KitchenDeleteDialog.allowed(this.permissions, 'meal');

  protected readonly recipe = viewChild(MealRecipe);
  private readonly leave = viewChild.required(AmsLeaveConfirm);

  protected readonly detail = safeRxResource({ params: () => this.mealId() ?? undefined, stream: ({ params }) => this.api.meal(params) });
  protected readonly m = computed(() => this.detail.value()?.meal ?? null);
  private readonly versions = computed(() => [...(this.detail.value()?.versions ?? [])].sort((a, b) => b.version - a.version));
  protected readonly current = computed(() => this.versions().find((v) => v.isCurrent) ?? null);
  /** The version on screen. */
  protected readonly active = computed(() => this.versions().find((v) => v.id === this.versionParam.id()) ?? this.current() ?? this.versions().at(0) ?? null);
  private readonly activeId = computed(() => this.active()?.id ?? null);
  protected readonly versionOptions = computed<readonly SegmentOption[]>(() =>
    this.versions().map((v) => ({ value: v.id, label: `النسخة ${v.version}${v.isCurrent ? ' (الحالية)' : ''}` })),
  );
  protected readonly notFound = computed(() => {
    const e = this.detail.error();
    return e instanceof HttpErrorResponse && (e.status === 404 || e.status === 400);
  });

  /** The calls of the meal and version on screen: an answer that comes after another was opened is written nowhere on it. */
  private readonly calls = new RecordCalls(computed(() => `${this.mealId()} ${this.activeId()}`));
  private readonly busy = this.calls.busy;
  protected readonly working = computed(() => this.busy() || !!this.recipe()?.busy());
  /** A change is on its way: nobody leaves. A read is nothing to wait for. */
  private readonly saving = computed(() => this.busy() || !!this.recipe()?.saving());
  private readonly refusal = signal<{ readonly at: Place; readonly text: string } | null>(null);
  protected readonly freezing = signal(false);

  /** The full page opens the same version; not while something is unsaved, because the way there does not ask. */
  protected readonly pageLink = computed(() => {
    const id = this.mealId();
    if (this.inPage() || !id || this.unsaved()) return null;
    const v = this.active();
    return `/kitchen/masters/meals/${id}${v ? `?version=${v.id}` : ''}`;
  });

  constructor() {
    useTypedWork(() => !this.gone && this.unsaved());
    // Another meal: nothing typed or refused in the one before follows it.
    effect(() => {
      this.mealId();
      this.form.set(null);
    });
    // Another version, not the same one read again: a refusal stays beside its button.
    effect(() => {
      this.mealId();
      this.activeId();
      this.freezing.set(false);
      this.refusal.set(null);
    });
  }

  protected refusalAt(place: Place): string | null {
    const r = this.refusal();
    return r?.at === place ? r.text : null;
  }

  /** Runs one call; its value when it went through and what it was made for is still on screen. What is shown is read again
   * whatever the answer, because a lost answer may still have been done. */
  private async run<T>(at: Place, call: Observable<T>, done: string): Promise<{ readonly value: T } | null> {
    if (this.working()) return null;
    const made = await this.calls.run(async (here) => {
      this.refusal.set(null);
      try {
        const value = await firstValueFrom(call);
        this.toast.show(done, 'success');
        return here() ? { value } : null;
      } catch (e) {
        if (here()) this.refusal.set({ at, text: e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الحفظ.' });
        return null;
      }
    });
    this.detail.reload();
    this.recipe()?.reload();
    if (!this.destroyed.destroyed) this.changed.emit();
    return made;
  }

  // ─── the recipe versions ─────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly stays = signal(0);

  protected async pickVersion(id: string): Promise<void> {
    if (await this.leave().mayLeave({ saving: this.saving(), changed: !!this.recipe()?.dirty() })) this.versionParam.open(id);
    else this.stays.update((n) => n + 1);
  }

  protected save(): void {
    this.refusal.set(null);
    void this.recipe()?.save();
  }

  protected afterSave(): void {
    this.detail.reload();
    this.changed.emit();
  }

  /** These three use the version as it is saved: what is typed is saved first. */
  private savedFirst(at: Place): boolean {
    const typed = !!this.recipe()?.dirty();
    this.refusal.set(typed ? { at, text: 'احفظ الوصفة أولًا.' } : null);
    return !typed;
  }

  /** «نسخة جديدة» copies the version on screen; the first recipe of a meal starts empty. */
  protected async copy(m: MealSummary, from: RecipeVersionSummary | null, at: Place): Promise<void> {
    if (!this.savedFirst(at)) return;
    const made = await this.run(
      at,
      this.api.createVersion(m.id, {
        nameAr: from?.nameAr ?? m.nameAr,
        mode: from?.mode ?? 'PerMeal',
        yieldServings: from?.yieldServings ?? 1,
        copyFromVersionId: from?.id ?? null,
      }),
      from ? 'أُنشئت نسخة جديدة من الوصفة.' : 'أُنشئت الوصفة. أضف أصنافها.',
    );
    if (made) this.versionParam.open(made.value.id);
  }

  protected async activate(v: RecipeVersionSummary): Promise<void> {
    if (!this.savedFirst('main')) return;
    await this.run('main', this.api.activateVersion(v.id), 'أصبحت النسخة الحالية.');
  }

  protected askFreeze(): void {
    if (this.savedFirst('recipe')) this.freezing.set(true);
  }

  protected async freeze(v: RecipeVersionSummary): Promise<void> {
    if (!this.savedFirst('main')) return;
    const here = this.calls.watch();
    await this.run('main', this.api.freezeVersion(v.id), 'جُمّدت النسخة.');
    if (here()) this.freezing.set(false);
  }

  protected afterVersionDelete(): void {
    this.versionParam.close();
    this.afterSave();
  }

  // ─── the meal ────────────────────────────────────────────────────────────────────────────────────────────────────────
  /** The meal's data while it is edited. */
  protected readonly form = signal<MealForm | null>(null);
  private readonly dataChanged = computed(() => {
    const m = this.m();
    const f = this.form();
    return !!m && !!f && JSON.stringify(f) !== JSON.stringify(mealFormOf(m));
  });
  private readonly categories = safeRxResource({ params: () => (this.mealId() && this.canUpdate() ? true : undefined), stream: () => this.api.categories(true) });
  /** A stopped category stays only on the meal that has it. */
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() =>
    (this.categories.value() ?? []).filter((c) => c.isActive || c.id === this.m()?.categoryId).map((c) => ({ value: c.id, label: c.nameAr })),
  );

  protected cancelData(): void {
    this.form.set(null);
    this.refusal.set(null);
  }

  protected async saveData(m: MealSummary, form: MealForm): Promise<void> {
    const request = mealRequest(form);
    if (typeof request === 'string') return this.refusal.set({ at: 'data', text: request });
    if (await this.run('data', this.api.updateMeal(m.id, request), 'حُفظت بيانات الوجبة.')) this.form.set(null);
  }

  protected async toggleActive(m: MealSummary): Promise<void> {
    await this.run('main', this.api.setMealActive(m.id, !m.isActive), m.isActive ? 'أُوقفت الوجبة.' : 'فُعّلت الوجبة.');
  }

  private gone = false;
  protected afterMealDelete(): void {
    this.gone = true;
    this.deleted.emit();
  }

  // ─── leaving ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly unsaved = computed(() => this.dataChanged() || !!this.recipe()?.dirty());

  /** Asks about what is typed and not saved; a deleted meal has nothing to keep. */
  mayLeave(): boolean | Promise<boolean> {
    return this.gone || this.leave().mayLeave({ saving: this.saving(), changed: this.unsaved() });
  }

  protected async close(): Promise<void> {
    if (await this.mayLeave()) this.closed.emit();
  }
}
