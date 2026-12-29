import { HttpErrorResponse } from '@angular/common/http';
import type { Observable } from 'rxjs';
import { Component, computed, inject, signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnDurationTypeItem, SpnUnit } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable } from '@ui/table/table';
import { checkedOf } from '@util/dom';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { spnTable } from '../spn-table';
import { options, spnLabel } from '../spn-shared';

/**
 * «فترات الكفالة»: the sponsorship period types (`/api/spn/duration-types`), a section of the group's one settings page
 * (`/beneficiaries/settings/periods`). Moved from the sponsorships «الإعدادات» tab, not copied: that tab keeps the
 * engine's three numbers only.
 */
@Component({
  selector: 'app-spn-duration-types',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDialog, AmsField, AmsListFrame, AmsPageFrame, AmsPill, AmsTable],
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="فترات الكفالة"
      testId="spn-durations"
      [loading]="durations.isLoading()"
      [failed]="!!durations.error()"
      [rowCount]="durations.value()?.length ?? 0"
      errorMessage="تعذّر تحميل القائمة."
      emptyTitle="لا توجد فترات بعد."
      (retried)="durations.reload()"
    >
      <span listSummary><strong class="section">فترات الكفالة</strong> تُستخدم للاحتياجات المتكررة ودفعات الكفلاء.</span>
      @if (canEdit()) {
        <ams-button listCreate variant="primary" (click)="openNew()" data-testid="spn-duration-new">إضافة</ams-button>
      }
      <ams-table
        data-testid="spn-durations"
        label="فترات الكفالة"
        [asList]="true"
        [stack]="true"
        [customizable]="false"
        [interactiveRows]="canEdit()"
        [columns]="durationTable.columns"
        [rows]="durations.value() ?? []"
        [rowId]="durationId"
        [cellText]="durationTable.cellText"
        (rowClicked)="openEdit($event)"
      >
        <ng-template amsCellTemplate="name" let-row><span class="one" [title]="row.nameAr">{{ row.nameAr }}</span></ng-template>
        <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="row.isActive ? 'success' : 'archived'">{{ row.isActive ? 'نشط' : 'غير نشط' }}</ams-pill></ng-template>
      </ams-table>
    </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="dialogOpen" [title]="editId() ? 'تعديل فترة' : 'إضافة فترة'" saveLabel="حفظ" [busy]="busy()" (saved)="saveDuration()" testId="spn-duration-dialog">
      <div class="grid2">
        <ams-field class="full" label="الاسم" [(value)]="dName" [error]="dError()" />
        <ams-field kind="number" label="كل" [(value)]="dEvery" />
        <ams-field kind="select" label="الوحدة" [options]="unitOptions" [(value)]="dUnit" />
        <ams-field kind="number" label="الترتيب" [(value)]="dOrder" />
        <label class="check"><input type="checkbox" [checked]="dActive()" (change)="dActive.set(checkedOf($event))" /> نشط</label>
      </div>
    </ams-dialog>
  `,
  styleUrl: '../spn.scss',
  styles: `
    /* The name takes what the other columns leave, on one line; the row's window shows it whole. */
    ams-table ::ng-deep .ams-tablewrap :is(th, td):first-child { width: 100%; max-width: 0; }
    ams-table ::ng-deep .ams-tablewrap .one { white-space: nowrap; }
    .one { display: block; overflow: hidden; text-overflow: ellipsis; }
  `,
})
export class SpnDurationTypes {
  protected readonly checkedOf = checkedOf;
  private readonly api = inject(SpnApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly canEdit = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Settings));

  protected readonly durations = safeRxResource({ params: () => ({}), stream: () => this.api.durationTypes(true) });
  protected readonly durationId = (d: SpnDurationTypeItem): string => d.id;
  /** A row click opens its edit window (when the caller may edit). */
  protected readonly durationTable = spnTable<SpnDurationTypeItem>([
    { key: 'name', label: 'الاسم', stackRole: 'main', text: (d) => d.nameAr },
    { key: 'every', label: 'كل', numeric: true, text: (d) => String(d.every) },
    { key: 'unit', label: 'الوحدة', text: (d) => spnLabel('spnUnit', d.unit) },
    { key: 'order', label: 'الترتيب', numeric: true, hideAt: 'phone', text: (d) => String(d.sortOrder) },
    { key: 'status', label: 'الحالة', stackRole: 'end', text: (d) => (d.isActive ? 'نشط' : 'غير نشط') },
  ]);

  protected readonly busy = signal(false);
  protected readonly unitOptions = options('spnUnit', ['Day', 'Week', 'Month', 'Year']);
  protected readonly dialogOpen = signal(false);
  protected readonly editId = signal<string | null>(null);
  protected readonly dName = signal<string | null>('');
  protected readonly dEvery = signal<number | null>(1);
  protected readonly dUnit = signal<string | null>('Month');
  protected readonly dOrder = signal<number | null>(0);
  protected readonly dActive = signal(true);
  protected readonly dError = signal('');

  protected openNew(): void {
    this.editId.set(null);
    this.dName.set('');
    this.dEvery.set(1);
    this.dUnit.set('Month');
    this.dOrder.set((this.durations.value()?.length ?? 0) + 1);
    this.dActive.set(true);
    this.dError.set('');
    this.dialogOpen.set(true);
  }

  protected openEdit(d: SpnDurationTypeItem): void {
    this.editId.set(d.id);
    this.dName.set(d.nameAr);
    this.dEvery.set(d.every);
    this.dUnit.set(d.unit);
    this.dOrder.set(d.sortOrder);
    this.dActive.set(d.isActive);
    this.dError.set('');
    this.dialogOpen.set(true);
  }

  protected saveDuration(): void {
    const name = (this.dName() ?? '').trim();
    if (!name) {
      this.dError.set('الاسم مطلوب.');
      return;
    }
    const body = { nameAr: name, unit: (this.dUnit() ?? 'Month') as SpnUnit, every: this.dEvery() ?? 1, sortOrder: this.dOrder() ?? 0, isActive: this.dActive() };
    const id = this.editId();
    this.busy.set(true);
    const call: Observable<unknown> = id ? this.api.updateDurationType(id, body) : this.api.createDurationType(body);
    call.subscribe({
      next: () => {
        this.busy.set(false);
        this.dialogOpen.set(false);
        this.durations.reload();
        this.toast.show('حُفظت الفترة.', 'success');
      },
      error: (e: HttpErrorResponse) => {
        this.busy.set(false);
        this.dError.set(this.errors.messageFor(e));
      },
    });
  }
}
