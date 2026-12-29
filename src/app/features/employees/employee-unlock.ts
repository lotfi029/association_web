import { HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { ToastBus } from '@util/toast-bus';
import { EmployeeApiService } from './services/employee-api.service';

/** «فك القفل», from a row of the list and from the person's window (association_docs#182). Each of the two provides its own. */
@Injectable()
export class EmployeeUnlock {
  private readonly api = inject(EmployeeApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  /** The people whose accounts are being unlocked: each runs by itself. */
  private readonly running = signal<ReadonlySet<string>>(new Set());
  /** The last refusal of each, in the words of the server. */
  private readonly refusals = signal<ReadonlyMap<string, string>>(new Map());

  /** True once it is unlocked; `done` is then said. */
  async unlock(employeeId: string, done: string): Promise<boolean> {
    if (this.busyFor(employeeId)) return false;
    this.running.update((ids) => new Set([...ids, employeeId]));
    this.forget(employeeId);
    try {
      await firstValueFrom(this.api.unlock(employeeId));
    } catch (e: unknown) {
      const text = e instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(e) : 'حدث خطأ.';
      this.refusals.update((all) => new Map([...all, [employeeId, text]]));
      return false;
    } finally {
      this.running.update((ids) => new Set([...ids].filter((id) => id !== employeeId)));
    }
    this.toast.show(done, 'success');
    return true;
  }

  busyFor(employeeId: string): boolean {
    return this.running().has(employeeId);
  }

  refusalFor(employeeId: string): string | null {
    return this.refusals().get(employeeId) ?? null;
  }

  /** The refusal of this person is over. */
  forget(employeeId: string): void {
    this.refusals.update((all) => new Map([...all].filter(([id]) => id !== employeeId)));
  }
}
