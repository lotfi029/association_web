import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { roleLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import type { RoleDetail } from '../models/role.model';
import type { PermissionDifference } from '../permission-sets';
import { CHANGE_TIMING, reachAr } from '../role-words';
import { RoleApiService } from '../services/role-api.service';
import { RolePermissionChanges } from './role-permission-changes';

/**
 * Giving a changed default role its definition back (association_docs#185), the same from its side window and its page: `ask()`
 * opens the question, which lists what would be added and removed. It is the role as it is saved that goes back, so changes
 * that wait on the page are lost with it, and the question says so.
 */
@Component({
  selector: 'app-role-restore',
  imports: [AmsConfirmDialog, RolePermissionChanges],
  template: `
    <ams-confirm-dialog [(open)]="open" title="استعادة الصلاحيات الافتراضية" [description]="description()" confirmLabel="استعادة" [busy]="busy()" (confirmed)="restore()">
      @if (unsaved()) {
        <p class="unsaved" role="note">غيّرت صلاحيات في هذه الصفحة ولم تحفظها. إن استعدت الآن ضاع ما غيّرته.</p>
      }
      <app-role-permission-changes [changes]="back()" />
      @if (memberCount() !== 0) {
        <p>{{ timing }}</p>
      }
      @if (refusal(); as why) {
        <p class="error" role="alert">{{ why }}</p>
      }
    </ams-confirm-dialog>
  `,
  styles: `
    p {
      margin: 0;
    }
    .unsaved {
      color: var(--warning);
    }
    .error {
      color: var(--danger);
    }
  `,
})
export class RoleRestore {
  private readonly api = inject(RoleApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly role = input.required<RoleDetail>();
  /** From the definition to the role as it is; restoring goes the other way. */
  readonly change = input.required<PermissionDifference>();
  /** Null while the members load, or when they did not. */
  readonly memberCount = input.required<number | null>();
  /** Changes to its permissions wait on the page. */
  readonly unsaved = input(false);
  readonly restored = output<void>();

  protected readonly open = signal(false);
  readonly busy = signal(false);
  protected readonly refusal = signal<string | null>(null);
  protected readonly timing = CHANGE_TIMING;
  protected readonly back = computed<PermissionDifference>(() => ({ added: this.change().removed, removed: this.change().added }));
  protected readonly description = computed(() => `يعود دور «${roleLabel(this.role().name, this.role().nameAr)}» كما عُرّف في النظام. ${reachAr(this.memberCount())}`);

  ask(): void {
    this.refusal.set(null);
    this.open.set(true);
  }

  protected async restore(): Promise<void> {
    this.busy.set(true);
    this.refusal.set(null);
    try {
      await firstValueFrom(this.api.restoreDefaults(this.role().id));
    } catch (error: unknown) {
      this.refusal.set(error instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(error) : 'حدث خطأ.');
      return;
    } finally {
      this.busy.set(false);
    }
    this.open.set(false);
    this.toast.show('عاد الدور إلى صلاحياته الافتراضية.', 'success');
    this.restored.emit();
  }
}
