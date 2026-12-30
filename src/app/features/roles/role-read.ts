import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, linkedSignal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { RoleWrites } from '@data/hr/role-writes';
import { safeHttpResource } from '@util/safe-resource';
import type { PermissionCatalogEntry, RoleDetail } from './models/role.model';
import { withPermissions } from './permission-sets';

/** What `role` follows: which role, what was read of it, and whether the API says it is gone. */
interface RoleRead {
  readonly id: string | null;
  readonly read: RoleDetail | undefined;
  readonly gone: boolean;
}

/**
 * The role on screen, the same for its side window and its page. It is read again after every change to it, whichever window
 * made it; `leaving` is true when it is being deleted here, so that nobody asks for a role that is gone. In an injection
 * context.
 */
export function readRole(roleId: () => string | null, catalog: () => readonly PermissionCatalogEntry[] | undefined, leaving: () => boolean) {
  const errorDisplay = inject(ErrorDisplayService);
  const detail = safeHttpResource<RoleDetail>(() => {
    const id = roleId();
    return id ? `/api/roles/${id}` : undefined;
  });
  const missing = computed(() => (detail.error() as { status?: number } | undefined)?.status === 404);
  /** The role as it was last read. When a read after a change fails the role stays, and with it what was typed or changed and
   * not saved. Only another role, or one that is gone, takes its place. */
  const role = linkedSignal<RoleRead, RoleDetail | null>({
    source: () => ({ id: roleId(), read: detail.value(), gone: missing() }),
    computation: ({ id, read, gone }, last) => read ?? (!gone && last?.source.id === id ? last.value : null),
  }).asReadonly();

  inject(RoleWrites).onEach(({ roleId: changed, given, named, deleted, version }) => {
    if (changed === null || changed !== roleId() || (deleted && leaving())) return;
    const now = role();
    // As it was saved at once; the read after it brings what the API makes of it.
    if (now && (given || named)) {
      const saved = given ? withPermissions(now, given === 'default' ? (now.defaultPermissions ?? []) : given, catalog() ?? []) : now;
      detail.value.set({ ...saved, ...named, version: version ?? now.version });
    }
    detail.reload();
  });

  return {
    role,
    missing,
    /** Why the last read failed, in the words of the server where it sent any. */
    failure: computed(() => {
      const error = detail.error();
      if (!error) return null;
      return error instanceof HttpErrorResponse && errorDisplay.problemOf(error)?.detail ? errorDisplay.messageFor(error) : 'تعذّر تحميل بيانات الدور.';
    }),
    reload: () => detail.reload(),
  };
}
