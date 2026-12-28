import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDialog } from '@ui/dialog/dialog';
import { roleLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import type { RoleDetail } from '../models/role.model';
import { RoleApiService } from '../services/role-api.service';

/**
 * Deleting a role the association added (association_docs#186), the same from its side window and its page: `ask()` opens the
 * question. A role with members is not deleted: the window says why instead of asking.
 */
@Component({
  selector: 'app-role-delete',
  imports: [AmsConfirmDialog, AmsDialog],
  template: `
    <ams-confirm-dialog
      [open]="open() && !memberCount()"
      (openChange)="!$event && open.set(false)"
      [title]="title()"
      description="يُحذف نهائيًا، ولا يمكن التراجع."
      confirmLabel="حذف الدور"
      [busy]="busy()"
      (confirmed)="remove()"
    >
      @if (refusal(); as msg) {
        <p class="error" role="alert">{{ msg }}</p>
      }
    </ams-confirm-dialog>
    <ams-dialog [open]="open() && !!memberCount()" (openChange)="!$event && open.set(false)" [title]="title()" [showSave]="false" testId="role-has-members">
      <p class="why">للدور أعضاء ({{ memberCount() }}). انقلهم إلى دور آخر قبل حذفه.</p>
    </ams-dialog>
  `,
  styles: `
    .why,
    .error {
      margin: 0;
    }
    .error {
      color: var(--danger);
    }
  `,
})
export class RoleDelete {
  private readonly api = inject(RoleApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly role = input.required<RoleDetail>();
  /** Null while the members load, or when they did not: the API then has the last word. */
  readonly memberCount = input.required<number | null>();
  readonly deleted = output<void>();

  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly refusal = signal<string | null>(null);
  protected readonly title = computed(() => `حذف دور «${roleLabel(this.role().name, this.role().nameAr)}»`);

  ask(): void {
    this.refusal.set(null);
    this.open.set(true);
  }

  protected async remove(): Promise<void> {
    this.busy.set(true);
    this.refusal.set(null);
    try {
      await firstValueFrom(this.api.remove(this.role().id));
    } catch (error: unknown) {
      this.refusal.set(error instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(error) : 'حدث خطأ.');
      return;
    } finally {
      this.busy.set(false);
    }
    this.open.set(false);
    this.toast.show('حُذف الدور.', 'success');
    this.deleted.emit();
  }
}
