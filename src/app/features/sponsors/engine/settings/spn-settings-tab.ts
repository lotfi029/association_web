import { HttpErrorResponse } from '@angular/common/http';
import type { Observable } from 'rxjs';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnDurationTypeItem, SpnUnit } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable } from '@ui/table/table';
import { spnTable } from '../spn-table';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { options, spnLabel } from '../spn-shared';

/** SPN «الإعدادات»: the engine's three settings and the duration types (`/api/spn/settings`, `/duration-types`). */
@Component({
  selector: 'app-spn-settings-tab',
  imports: [AmsButton, AmsCard, AmsCellTemplateDirective, AmsDialog, AmsEmpty, AmsField, AmsPill, AmsTable],
  template: `
    <ams-card heading="إعدادات الكفالات">
      @if (settings.value(); as s) {
        <div class="grid2">
          <ams-field kind="number" label="يوم بداية الشهر الجديد" hint="من 1 إلى 28: بعده يُعرض الشهر التالي" [(value)]="switchDay" [disabled]="!canEdit()" />
          <ams-field kind="number" label="أيام السماح قبل التأخر" [(value)]="grace" [disabled]="!canEdit()" />
          <ams-field kind="number" label="حد الاعتماد (جنيه)" hint="تكلفة أعلى منه تحتاج اعتمادًا" [(value)]="limit" [disabled]="!canEdit()" />
        </div>
        @if (canEdit()) {
          <div class="btnrow">
            <ams-button variant="primary" [disabled]="busy()" (click)="saveSettings()" data-testid="spn-settings-save">حفظ</ams-button>
          </div>
        }
      } @else if (settings.error()) {
        <p class="error" role="alert">تعذّر تحميل الإعدادات. <button class="linkbtn" (click)="settings.reload()">إعادة المحاولة</button></p>
      } @else {
        <p class="muted">جارٍ التحميل…</p>
      }
    </ams-card>

    <ams-card heading="أنواع المدد">
      <div class="sec">
        <span class="muted">تُستخدم للاحتياجات المتكررة ودفعات الكفلاء.</span>
        <span class="spacer"></span>
        @if (canEdit()) {
          <ams-button variant="primary" size="sm" (click)="openNew()" data-testid="spn-duration-new">نوع جديد</ams-button>
        }
      </div>
      @if (durations.value()?.length) {
        <ams-table
          data-testid="spn-durations"
          label="أنواع المدد"
          [stack]="true"
          [customizable]="false"
          [interactiveRows]="canEdit()"
          [columns]="durationTable.columns"
          [rows]="durations.value() ?? []"
          [rowId]="durationId"
          [cellText]="durationTable.cellText"
          (rowClicked)="openEdit($event)"
        >
          <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="row.isActive ? 'success' : 'archived'">{{ row.isActive ? 'نشط' : 'غير نشط' }}</ams-pill></ng-template>
        </ams-table>
      } @else if (durations.isLoading()) {
        <p class="muted">جارٍ التحميل…</p>
      } @else {
        <ams-empty message="لا أنواع مدد بعد." />
      }
    </ams-card>

    <ams-dialog [(open)]="dialogOpen" [title]="editId() ? 'تعديل نوع المدة' : 'نوع مدة جديد'" saveLabel="حفظ" [busy]="busy()" (saved)="saveDuration()" testId="spn-duration-dialog">
      <div class="grid2">
        <ams-field class="full" label="الاسم" [(value)]="dName" [error]="dError()" />
        <ams-field kind="number" label="كل" [(value)]="dEvery" />
        <ams-field kind="select" label="الوحدة" [options]="unitOptions" [(value)]="dUnit" />
        <ams-field kind="number" label="الترتيب" [(value)]="dOrder" />
        <label class="check"><input type="checkbox" [checked]="dActive()" (change)="dActive.set($any($event.target).checked)" /> نشط</label>
      </div>
    </ams-dialog>
  `,
  styleUrl: '../spn.scss',
})
export class SpnSettingsTab {
  private readonly api = inject(SpnApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly canEdit = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Settings));
  protected readonly money = money;

  protected readonly settings = safeRxResource({ params: () => ({}), stream: () => this.api.settings() });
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

  protected readonly switchDay = signal<number | null>(null);
  protected readonly grace = signal<number | null>(null);
  protected readonly limit = signal<number | null>(null);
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

  constructor() {
    effect(() => {
      const s = this.settings.value();
      if (!s) return;
      this.switchDay.set(s.monthSwitchDay);
      this.grace.set(s.graceDays);
      this.limit.set(s.approvalLimit);
    });
  }


  protected saveSettings(): void {
    this.busy.set(true);
    this.api
      .updateSettings({ monthSwitchDay: this.switchDay() ?? 0, graceDays: this.grace() ?? 0, approvalLimit: this.limit() ?? 0 })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.toast.show('حُفظت الإعدادات.', 'success');
          this.settings.reload();
        },
        error: (e: HttpErrorResponse) => {
          this.busy.set(false);
          this.toast.show(this.errors.messageFor(e), 'danger');
        },
      });
  }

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
        this.toast.show('حُفظ نوع المدة.', 'success');
      },
      error: (e: HttpErrorResponse) => {
        this.busy.set(false);
        this.dError.set(this.errors.messageFor(e));
      },
    });
  }
}
