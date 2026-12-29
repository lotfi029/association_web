import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

/** SPN «الإعدادات»: the engine's three settings (`/api/spn/settings`). The period types are a section of the group's
 * settings page now (`spn-duration-types.ts`, `/beneficiaries/settings/periods`). */
@Component({
  selector: 'app-spn-settings-tab',
  imports: [AmsButton, AmsCard, AmsField, AmsLoadError, AmsLoading, AmsPageFrame],
  template: `
    <ams-page-frame>
    <ams-card heading="إعدادات الكفالات">
      @if (settings.value(); as s) {
        <div class="grid2">
          <ams-field kind="number" label="يوم بداية الشهر الجديد" hint="من 1 إلى 28: بعده يُعرض الشهر التالي" [(value)]="switchDay" [disabled]="!canEdit()" />
          <ams-field kind="number" label="أيام السماح قبل التأخر" [(value)]="grace" [disabled]="!canEdit()" />
          <ams-field kind="number" label="حد الاعتماد (جنيه)" hint="تكلفة أعلى منه تحتاج اعتمادًا" [(value)]="limit" [disabled]="!canEdit()" />
        </div>
        @if (canEdit()) {
          <div class="btnrow card-foot">
            <ams-button variant="primary" [disabled]="busy()" (click)="saveSettings()" data-testid="spn-settings-save">حفظ</ams-button>
          </div>
        }
      } @else if (settings.error()) {
        <ams-load-error message="تعذّر تحميل الإعدادات." (retried)="settings.reload()" />
      } @else {
        <ams-loading />
      }
    </ams-card>
    </ams-page-frame>
  `,
  styleUrl: '../spn.scss',
})
export class SpnSettingsTab {
  private readonly api = inject(SpnApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly canEdit = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Settings));

  protected readonly settings = safeRxResource({ params: () => ({}), stream: () => this.api.settings() });

  protected readonly switchDay = signal<number | null>(null);
  protected readonly grace = signal<number | null>(null);
  protected readonly limit = signal<number | null>(null);
  protected readonly busy = signal(false);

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
}
