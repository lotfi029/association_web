import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, inject } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { hasCode } from '@core/errors/api-error';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer } from '@core/errors/lost-answer';
import { type RoleWrite, RoleWrites } from '@data/hr/role-writes';
import { ToastBus } from '@util/toast-bus';

export interface RoleRefusal {
  readonly error: unknown;
  readonly text: string;
}

export interface RoleWriter {
  /** The window that sent the change was left. */
  readonly gone: boolean;
  /**
   * Sends one change of a role that is there; `call` answers with its new version, or null when it has none. Null once it is done, and `said` is then said; else why not: `done` is what may
   * have happened when no answer came («حذف الدور تم»). Whatever shows roles reads them again (`RoleWrites`), also when the
   * change was refused because the role is no longer as it was read, and nothing of this depends on the window: a refusal that comes after it was left is a toast.
   */
  send(call: Observable<string | null>, write: RoleWrite, words: { readonly done: string; readonly said: string }): Promise<RoleRefusal | null>;
  /** Why something failed; `lost` is said when no answer came. */
  refused(error: unknown, lost?: string): RoleRefusal;
}

/** For the windows that change a role. In an injection context. */
export function roleWriter(): RoleWriter {
  const errorDisplay = inject(ErrorDisplayService);
  const toast = inject(ToastBus);
  const writes = inject(RoleWrites);
  const window = inject(DestroyRef);

  const refused: RoleWriter['refused'] = (error, lost) => {
    const text = lost && noAnswer(error) ? lost : error instanceof HttpErrorResponse ? errorDisplay.refusalFor(error) : 'حدث خطأ.';
    if (window.destroyed) toast.show(text, 'danger');
    return { error, text };
  };
  return {
    get gone() {
      return window.destroyed;
    },
    refused,
    async send(call, write, { done, said }) {
      let version: string | null;
      try {
        version = await firstValueFrom(call);
      } catch (error: unknown) {
        // Stale: someone else changed the role since it was read, and nothing of this change was made.
        if (noAnswer(error) || hasCode(error, 'Role.Stale')) writes.made({ roleId: write.roleId });
        return refused(error, mayBeDone(done));
      }
      writes.made(version ? { ...write, version } : write);
      toast.show(said, 'success');
      return null;
    },
  };
}
