import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';
import { LeavePolicySettings } from '../models/leave.model';
import { LeaveApiService } from '../services/leave-api.service';
import { safeHttpResource } from '@util/safe-resource';

/**
 * D3 (design v2, plan §1.2 «policy moves to Settings»): «سياسة الإجازات» — the policy card of the leaves page, moved
 * unchanged into the Settings hub (section `leave-policy`): read with `Settings.View`, edit with `Settings.Update`.
 */
@Component({
  selector: 'app-leave-policy-page',
  imports: [AmsButton, AmsCard, AmsField],
  template: `
    <div class="pagehead">
      <div>
        <h1>سياسة الإجازات</h1>
        <p>حدود الأذونات والرصيد السنوي الافتراضي. التغيير يسري على الطلبات الجديدة.</p>
      </div>
    </div>
    <ams-card heading="سياسة الإجازات">
      @if (!editing()) {
        @if (policy.value(); as p) {
          <dl class="deflist">
            <dt>الحد الأقصى للإذن الواحد</dt>
            <dd class="num">{{ p.maxHoursPerRequest }} ساعات</dd>
            <dt>الحد الشهري للأذونات</dt>
            <dd class="num">{{ p.maxHoursPerMonth }} ساعة</dd>
            <dt>الرصيد السنوي الافتراضي</dt>
            <dd class="num">{{ p.defaultAnnualDays }} يوم</dd>
          </dl>
          @if (canEdit()) {
            <ams-button variant="secondary" size="sm" (click)="startEdit()">تعديل</ams-button>
          }
        }
      } @else {
        <form class="edit-form" (submit)="$event.preventDefault(); save()">
          <ams-field
            label="الحد الأقصى للإذن الواحد (1-24)"
            kind="number"
            [value]="form().maxHoursPerRequest"
            (valueChange)="form.set({ ...form(), maxHoursPerRequest: $any($event) })"
          />
          <ams-field
            label="الحد الشهري للأذونات"
            kind="number"
            [value]="form().maxHoursPerMonth"
            (valueChange)="form.set({ ...form(), maxHoursPerMonth: $any($event) })"
          />
          <ams-field
            label="الرصيد السنوي الافتراضي (0-365)"
            kind="number"
            [value]="form().defaultAnnualDays"
            (valueChange)="form.set({ ...form(), defaultAnnualDays: $any($event) })"
          />
          @if (error(); as msg) {
            <p class="inline-error">{{ msg }}</p>
          }
          <div class="edit-form__actions">
            <ams-button type="submit" variant="primary" size="sm" [disabled]="saving()">حفظ</ams-button>
            <ams-button variant="ghost" size="sm" (click)="editing.set(false)">إلغاء</ams-button>
          </div>
        </form>
      }
    </ams-card>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--s5);
    }
    .edit-form {
      display: flex;
      flex-direction: column;
      gap: var(--s3);
      max-width: 420px;
    }
    .edit-form__actions {
      display: flex;
      gap: var(--s2);
    }
    .deflist {
      display: grid;
      grid-template-columns: 220px 1fr;
      gap: var(--s3) var(--s4);
      font-size: var(--fs-body);
      margin: 0 0 var(--s4);
    }
    .deflist dt {
      color: var(--text-2);
      font-size: var(--fs-sm);
    }
    .deflist dd {
      margin: 0;
      font-weight: 500;
    }
    .inline-error {
      font-size: var(--fs-sm);
      color: var(--danger);
      background: var(--danger-bg);
      border: 1px solid var(--danger-bd);
      border-radius: var(--r-input);
      padding: var(--s3);
    }
  `,
})
export class LeavePolicyPage {
  private readonly api = inject(LeaveApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly canEdit = computed(() => this.permissions.has(SettingsPermissions.Update));
  protected readonly policy = safeHttpResource<LeavePolicySettings>(() => '/api/leaves/policy');
  protected readonly editing = signal(false);
  protected readonly form = signal<LeavePolicySettings>({ maxHoursPerRequest: 4, maxHoursPerMonth: 12, defaultAnnualDays: 21 });
  protected readonly error = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected startEdit(): void {
    const p = this.policy.value();
    if (p) this.form.set(p);
    this.editing.set(true);
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.updatePolicy(this.form()));
      this.editing.set(false);
      this.policy.reload();
      this.toast.show('تم حفظ سياسة الإجازات.', 'success');
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.saving.set(false);
    }
  }
}
