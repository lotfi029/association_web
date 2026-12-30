import { Injectable } from '@angular/core';
import { Writes } from './writes';

export interface RoleWrite {
  /** Null when no answer came to a new role, so its id is not known. */
  readonly roleId: string | null;
  /** The permissions it has now: the whole set, or its definition again. */
  readonly given?: readonly string[] | 'default';
  /** The name and the description it has now. */
  readonly named?: { readonly nameAr: string | null; readonly description: string | null };
  readonly deleted?: boolean;
  /** The version the change left it in, for the next change. */
  readonly version?: string;
}

/** Every role made, changed or deleted in the app, and every one that may have been (no answer came) or that someone else
 * changed (`Role.Stale`), so that the list and the role on screen are read again, also when the window that sent the change is gone. */
@Injectable({ providedIn: 'root' })
export class RoleWrites extends Writes<RoleWrite> {}
