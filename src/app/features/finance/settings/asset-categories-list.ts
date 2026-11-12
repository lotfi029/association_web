import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { AssetsApiService } from '@data/finance/assets-api.service';
import type { AssetCategoryItem } from '@data/finance/models/asset.model';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { activePill, safeValue } from '../shared/finance-errors';
import { assetErrorMessage } from '../assets/asset-errors';
import { safeHttpResource } from '@util/safe-resource';

/**
 * R2W7 — Settings › «فئات الأصول»: `GET /api/finance/assets/categories?includeInactive=true` (`Finance.Assets.View`);
 * add, rename / default life, stop / resume (`…Manage`; `Asset.CategoryNameTaken` on a duplicate name). A category's
 * default life fills the asset form's «العمر» (0 = لا يُهلك).
 */
@Component({
  selector: 'app-asset-categories-list',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill],
  template: `
    <div class="pagehead">
      <div>
        <h1>فئات الأصول</h1>
        <p>كل فئة لها عمر معتاد بالسنوات يُقترح عند إضافة أصل. 0 = لا يفقد قيمته (أراضٍ).</p>
      </div>
    </div>
    @if (canManage()) {
      <ams-card heading="فئة جديدة">
        <div class="inline-add" data-testid="asset-category-add">
          <ams-field label="اسم الفئة" hint="ⓘ مثل «أجهزة كمبيوتر»" [value]="newName()" (valueChange)="newName.set($any($event) ?? '')" />
          <ams-field label="العمر المعتاد (سنوات)" kind="number" [step]="1" [minValue]="0" [maxValue]="50" hint="ⓘ من 0 إلى 50" [value]="$any(newLife())" (valueChange)="newLife.set($any($event))" />
          <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="add()">إضافة</ams-button>
        </div>
      </ams-card>
    }
    <ams-card [flush]="true">
      @if (categories.isLoading() && !categories.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (rows().length === 0) {
        <ams-empty message="لا فئات بعد." />
      } @else {
        <ul class="cat-list" data-testid="asset-categories">
          @for (c of rows(); track c.id) {
            <li [attr.data-category]="c.nameAr">
              @if (editing() === c.id) {
                <div class="inline-add">
                  <ams-field label="اسم الفئة" [value]="editName()" (valueChange)="editName.set($any($event) ?? '')" />
                  <ams-field label="العمر المعتاد (سنوات)" kind="number" [step]="1" [minValue]="0" [maxValue]="50" [value]="$any(editLife())" (valueChange)="editLife.set($any($event))" />
                  <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="save(c)">حفظ</ams-button>
                  <ams-button variant="ghost" size="sm" (click)="editing.set(null)">إلغاء</ams-button>
                </div>
              } @else {
                <span class="cat-list__main"
                  ><strong>{{ c.nameAr }}</strong> — {{ c.defaultLifeYears ? c.defaultLifeYears + ' سنوات' : 'لا يُهلك' }}</span
                >
                <ams-pill [variant]="activePill(c.isActive).variant">{{ activePill(c.isActive).label }}</ams-pill>
                @if (canManage()) {
                  <ams-button variant="ghost" size="sm" (click)="startEdit(c)">تعديل</ams-button>
                  <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="toggle(c)">{{ c.isActive ? 'إيقاف' : 'تفعيل' }}</ams-button>
                }
              }
            </li>
          }
        </ul>
      }
      @if (error(); as msg) {
        <p class="inline-error" data-testid="asset-category-error">{{ msg }}</p>
      }
    </ams-card>
  `,
  styles: `
    .inline-add {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: var(--s2);
    }
    .inline-add > ams-field {
      flex: 1 1 200px;
      min-width: 0;
    }
    .cat-list {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .cat-list li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s2) var(--s3);
      padding: var(--s3) var(--s4);
      border-top: 1px solid var(--border);
    }
    .cat-list__main {
      flex: 1 1 220px;
      min-width: 0;
    }
  `,
  styleUrls: ['../shared/finance.scss'],
})
export class AssetCategoriesList {
  private readonly api = inject(AssetsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly activePill = activePill;
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Assets.Manage));

  protected readonly categories = safeHttpResource<readonly AssetCategoryItem[]>(() => ({ url: '/api/finance/assets/categories', params: { includeInactive: true } }));
  protected readonly rows = computed(() => [...(safeValue(this.categories) ?? [])].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.nameAr.localeCompare(b.nameAr, 'ar')));

  protected readonly newName = signal('');
  protected readonly newLife = signal<number | null>(5);
  protected readonly editing = signal<string | null>(null);
  protected readonly editName = signal('');
  protected readonly editLife = signal<number | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  private valid(name: string, life: number | null): string | null {
    if (!name.trim()) return 'اسم الفئة مطلوب.';
    if (life === null || !Number.isInteger(life) || life < 0 || life > 50) return 'العمر المعتاد عدد سنوات صحيح من 0 إلى 50.';
    return null;
  }

  protected add(): Promise<void> {
    const problem = this.valid(this.newName(), this.newLife());
    if (problem) {
      this.error.set(problem);
      return Promise.resolve();
    }
    return this.run(() => firstValueFrom(this.api.createCategory({ nameAr: this.newName().trim(), defaultLifeYears: this.newLife()! })), 'أُضيفت الفئة.', () => {
      this.newName.set('');
      this.newLife.set(5);
    });
  }

  protected startEdit(c: AssetCategoryItem): void {
    this.error.set(null);
    this.editing.set(c.id);
    this.editName.set(c.nameAr);
    this.editLife.set(c.defaultLifeYears);
  }

  protected save(c: AssetCategoryItem): Promise<void> {
    const problem = this.valid(this.editName(), this.editLife());
    if (problem) {
      this.error.set(problem);
      return Promise.resolve();
    }
    return this.run(() => firstValueFrom(this.api.updateCategory(c.id, { nameAr: this.editName().trim(), defaultLifeYears: this.editLife()! })), 'حُفظت الفئة.', () => this.editing.set(null));
  }

  protected toggle(c: AssetCategoryItem): Promise<void> {
    return this.run(() => firstValueFrom(this.api.setCategoryActive(c.id, !c.isActive)), c.isActive ? 'أُوقفت الفئة.' : 'فُعّلت الفئة.');
  }

  private async run(action: () => Promise<unknown>, done: string, after?: () => void): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.toast.show(done, 'success');
      after?.();
      this.categories.reload();
    } catch (error: unknown) {
      this.error.set(assetErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }
}
