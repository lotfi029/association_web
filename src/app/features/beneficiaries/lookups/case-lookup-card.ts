import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import type { CaseLookupItem, CaseLookupKind } from '@data/beneficiaries/models/case-data.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { ToastBus } from '@util/toast-bus';

/**
 * FC W2: one card per case-study lookup (governorates, centres, villages, income / expense / document types) in the
 * families' settings — list, add, rename, activate / deactivate (`Settings.View` / `Settings.Update`). A centre belongs to
 * a governorate and a village to a centre: the card shows one parent's rows at a time. A governorate carries its
 * national-id code (two digits). Never a delete.
 */
@Component({
  selector: 'app-case-lookup-card',
  imports: [AmsButton, AmsCard, AmsField, AmsPill],
  template: `
    <ams-card [heading]="heading()" [subheading]="items().length + ''" [attr.data-testid]="'case-lookup-' + kind()">
      @if (parentKind(); as pk) {
        <ams-field [label]="parentLabel()" kind="select" [options]="parentOptions()" [value]="parentId()" (valueChange)="parentId.set($any($event) ?? '')" [attr.data-testid]="'case-lookup-parent-' + kind()" />
      }
      @if (!parentKind() || parentId()) {
        <div class="rows">
          @for (item of items(); track item.id) {
            <div class="row">
              @if (renamingId() === item.id) {
                <div class="rename">
                  <ams-field label="الاسم" [value]="renameText()" (valueChange)="renameText.set($any($event))" />
                  @if (hasCode()) {
                    <ams-field label="كود المحافظة في الرقم القومي" [value]="renameCode()" (valueChange)="renameCode.set($any($event) ?? '')" />
                  }
                  <div class="form-actions">
                    <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="saveRename(item)">حفظ</ams-button>
                    <ams-button variant="ghost" size="sm" (click)="renamingId.set(null)">إلغاء</ams-button>
                  </div>
                </div>
              } @else {
                <div>
                  <b>{{ item.nameAr }}</b>
                  @if (item.code) {
                    <span class="code" dir="ltr">{{ item.code }}</span>
                  }
                </div>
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
            <ams-button variant="secondary" size="sm" (click)="adding.set(true)" [attr.data-testid]="'case-lookup-add-' + kind()">+ إضافة</ams-button>
          } @else {
            <div class="inline-form">
              <ams-field label="الاسم بالعربية" [value]="newName()" (valueChange)="newName.set($any($event))" />
              @if (hasCode()) {
                <ams-field label="كود المحافظة في الرقم القومي" [optional]="true" [value]="newCode()" (valueChange)="newCode.set($any($event) ?? '')" />
              }
              <div class="form-actions">
                <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="add()" [attr.data-testid]="'case-lookup-save-' + kind()">حفظ</ams-button>
                <ams-button variant="ghost" size="sm" (click)="adding.set(false)">إلغاء</ams-button>
              </div>
            </div>
          }
        }
      } @else {
        <p class="empty-note">اختر {{ parentLabel() }} لعرض القائمة.</p>
      }
    </ams-card>
  `,
  styleUrls: ['./beneficiary-lookups-page.scss'],
})
export class CaseLookupCard {
  private readonly api = inject(CaseDataApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  readonly kind = input.required<CaseLookupKind>();
  readonly heading = input.required<string>();

  protected readonly parentKind = computed<CaseLookupKind | null>(() =>
    this.kind() === 'centers' ? 'governorates' : this.kind() === 'villages' ? 'centers' : null,
  );
  protected readonly parentLabel = computed(() => (this.kind() === 'centers' ? 'المحافظة' : 'المركز'));
  protected readonly hasCode = computed(() => this.kind() === 'governorates');
  protected readonly parentId = signal('');

  private readonly parents = rxResource({
    params: () => this.parentKind(),
    stream: ({ params }) => (params ? this.api.adminList(params) : of([] as readonly CaseLookupItem[])),
  });
  /** A village's parent list is every centre: the label names its governorate too. */
  private readonly governorates = rxResource({
    params: () => this.kind() === 'villages',
    stream: ({ params }) => (params ? this.api.adminList('governorates') : of([] as readonly CaseLookupItem[])),
  });
  protected readonly parentOptions = computed<readonly FieldOption[]>(() => {
    const govs = new Map((this.governorates.value() ?? []).map((g) => [g.id, g.nameAr]));
    return (this.parents.value() ?? []).map((p) => ({
      value: p.id,
      label: p.parentId && govs.has(p.parentId) ? `${p.nameAr} — ${govs.get(p.parentId)}` : p.nameAr,
    }));
  });

  protected readonly list = rxResource({
    params: () => ({ kind: this.kind(), parent: this.parentKind() ? this.parentId() || null : null, needsParent: !!this.parentKind() }),
    stream: ({ params }) => (params.needsParent && !params.parent ? of([] as readonly CaseLookupItem[]) : this.api.adminList(params.kind, params.parent)),
  });
  protected readonly items = computed(() => this.list.value() ?? []);
  protected readonly canUpdate = computed(() => this.permissions.has(SettingsPermissions.Update));

  protected readonly adding = signal(false);
  protected readonly newName = signal('');
  protected readonly newCode = signal('');
  protected readonly renamingId = signal<string | null>(null);
  protected readonly renameText = signal('');
  protected readonly renameCode = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected startRename(item: CaseLookupItem): void {
    this.renamingId.set(item.id);
    this.renameText.set(item.nameAr);
    this.renameCode.set(item.code ?? '');
    this.error.set(null);
  }

  private codeError(code: string): boolean {
    if (code && !/^\d{2}$/.test(code)) {
      this.error.set('كود المحافظة رقمان.');
      return true;
    }
    return false;
  }

  protected async add(): Promise<void> {
    const name = this.newName().trim();
    const code = this.newCode().trim();
    if (!name) {
      this.error.set('الاسم بالعربية مطلوب.');
      return;
    }
    if (this.codeError(code)) return;
    await this.run(async () => {
      await firstValueFrom(this.api.create(this.kind(), { nameAr: name, parentId: this.parentId() || null, code: code || null }));
      this.newName.set('');
      this.newCode.set('');
      this.adding.set(false);
      this.toast.show('تمت الإضافة.', 'success');
    });
  }

  protected async saveRename(item: CaseLookupItem): Promise<void> {
    const name = this.renameText().trim();
    const code = this.renameCode().trim();
    if (!name) {
      this.error.set('الاسم بالعربية مطلوب.');
      return;
    }
    if (this.codeError(code)) return;
    await this.run(async () => {
      await firstValueFrom(this.api.update(this.kind(), item.id, { nameAr: name, sortOrder: item.sortOrder, code: code || null, isActive: item.isActive }));
      this.renamingId.set(null);
      this.toast.show('تم الحفظ.', 'success');
    });
  }

  protected async toggle(item: CaseLookupItem): Promise<void> {
    await this.run(() =>
      firstValueFrom(this.api.update(this.kind(), item.id, { nameAr: item.nameAr, sortOrder: item.sortOrder, code: item.code, isActive: !item.isActive })),
    );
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
