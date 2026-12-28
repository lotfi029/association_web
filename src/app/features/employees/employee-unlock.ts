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

  /** The person whose account is being unlocked. */
  readonly busyFor = signal<string | null>(null);
  /** The last refusal, in the words of the server. */
  readonly refusal = signal<{ readonly employeeId: string; readonly text: string } | null>(null);

  /** True once it is unlocked; `done` is then said. */
  async unlock(employeeId: string, done: string): Promise<boolean> {
    if (this.busyFor()) return false;
    this.busyFor.set(employeeId);
    this.refusal.set(null);
    try {
      await firstValueFrom(this.api.unlock(employeeId));
    } catch (e: unknown) {
      this.refusal.set({ employeeId, text: e instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(e) : 'حدث خطأ.' });
      return false;
    } finally {
      this.busyFor.set(null);
    }
    this.toast.show(done, 'success');
    return true;
  }

  refusalFor(employeeId: string): string | null {
    const refusal = this.refusal();
    return refusal?.employeeId === employeeId ? refusal.text : null;
  }
}
