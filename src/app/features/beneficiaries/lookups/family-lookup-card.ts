import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import { FamilyLookupsApiService, familyLookupAdminUrl } from '@data/beneficiaries/family-lookups-api.service';
import type { FamilyLookupItem, FamilyLookupKind } from '@data/beneficiaries/models/beneficiary.model';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';

/**
 * FAM-W1: one card per family lookup (education, work, health, income) in the families' settings section — list, add,
 * rename, activate / deactivate (`Settings.View` / `Settings.Update`, borrowed by the API). Never a delete: a deactivated
 * value disappears from the pickers and stays on every member / family that holds it.
 */
@Component({
  selector: 'app-family-lookup-card',
  imports: [AmsButton, AmsCard, AmsField, AmsPill],
  template: `
    <ams-card [heading]="heading()" [subheading]="items().length + ''" [attr.data-testid]="'lookup-card-' + kind()">
      <div class="rows">
        @for (item of items(); track item.id) {
          <div class="row">
            @if (renamingId() === item.id) {
              <div class="rename">
                <ams-field label="الاسم" [value]="renameText()" (valueChange)="renameText.set($any($event))" />
                <div class="form-actions">
                  <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="saveRename(item)">حفظ</ams-button>
                  <ams-button variant="ghost" size="sm" (click)="renamingId.set(null)">إلغاء</ams-button>
                </div>
              </div>
            } @else {
              <div><b>{{ item.nameAr }}</b></div>
              <div class="end">
                <ams-pill [variant]="item.isActive ? 'success' : 'archived'">{{ item.isActive ? 'نشط' : 'غير نشط' }}</ams-pill>
                @if (canUpdate()) {
                  <ams-button variant="ghost" size="sm" (click)="startRename(item)">إعادة تسمية</ams-button>
                  <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="toggle(item)">
                    {{ item.isActive ? 'إلغاء التفعيل' : 'تفعيل' }}
                  </ams-button>
                }
              </div>
            }
          </div>
        } @empty {
          <p class="empty-note">لا توجد قيم بعد.</p>
        }
      </div>
      @if (error(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
      @if (canUpdate()) {
        @if (!adding()) {
          <ams-button variant="secondary" size="sm" (click)="adding.set(true)">+ إضافة</ams-button>
        } @else {
          <div class="inline-form">
            <ams-field label="الاسم بالعربية" [value]="newName()" (valueChange)="newName.set($any($event))" />
            <div class="form-actions">
              <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="add()">حفظ</ams-button>
              <ams-button variant="ghost" size="sm" (click)="adding.set(false)">إلغاء</ams-button>
            </div>
          </div>
        }
      }
    </ams-card>
  `,
  styleUrl: './beneficiary-lookups-page.scss',
})
export class FamilyLookupCard {
  private readonly api = inject(FamilyLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  readonly kind = input.required<FamilyLookupKind>();
  readonly heading = input.required<string>();

  protected readonly list = httpResource<readonly FamilyLookupItem[]>(() => `${familyLookupAdminUrl(this.kind())}?includeInactive=true`);
  protected readonly items = computed(() => this.list.value() ?? []);
  protected readonly canUpdate = computed(() => this.permissions.has(SettingsPermissions.Update));

  protected readonly adding = signal(false);
  protected readonly newName = signal('');
  protected readonly renamingId = signal<string | null>(null);
  protected readonly renameText = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected startRename(item: FamilyLookupItem): void {
    this.renamingId.set(item.id);
    this.renameText.set(item.nameAr);
    this.error.set(null);
  }

  protected async add(): Promise<void> {
    const name = this.newName().trim();
    if (!name) {
      this.error.set('الاسم بالعربية مطلوب.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.create(this.kind(), { nameAr: name }));
      this.newName.set('');
      this.adding.set(false);
      this.toast.show('تمت الإضافة.', 'success');
    });
  }

  protected async saveRename(item: FamilyLookupItem): Promise<void> {
    const name = this.renameText().trim();
    if (!name) {
      this.error.set('الاسم بالعربية مطلوب.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.update(this.kind(), item.id, { nameAr: name, isActive: item.isActive }));
      this.renamingId.set(null);
      this.toast.show('تم الحفظ.', 'success');
    });
  }

  protected async toggle(item: FamilyLookupItem): Promise<void> {
    await this.run(() => firstValueFrom(this.api.update(this.kind(), item.id, { nameAr: item.nameAr, isActive: !item.isActive })));
  }

  private async run(action: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.list.reload();
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }
}
