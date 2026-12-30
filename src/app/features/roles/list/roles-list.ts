import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { PermissionService } from '@core/permissions/permission.service';
import { IdentityPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { RoleWrites } from '@data/hr/role-writes';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { arabicIncludes } from '@util/arabic-normalize';
import { roleLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import type { FailedCopy } from '../form/role-copy-failed';
import { type NewRole, RoleForm } from '../form/role-form';
import type { RoleSummary } from '../models/role.model';
import { RoleRecord } from '../record/role-record';
import { ROLE_GROUPS, roleDescription, roleGroup, roleKind } from '../role-words';

type RoleList = 'all' | 'changed' | 'own' | 'empty';

const LISTS: readonly { readonly key: RoleList; readonly label: string; readonly holds: (r: RoleSummary) => boolean }[] = [
  { key: 'all', label: 'الكل', holds: () => true },
  { key: 'changed', label: 'المعدّلة', holds: (r) => r.isDefault && !r.matchesDefault },
  { key: 'own', label: 'أضافتها الجمعية', holds: (r) => !r.isDefault },
  { key: 'empty', label: 'بلا أعضاء', holds: (r) => r.memberCount === 0 },
];

/** The counts and the kind have a width, so the groups' tables line up. */
const COLUMNS: readonly TableColumn[] = [
  { key: 'role', label: 'الدور', stackRole: 'main' },
  { key: 'members', label: 'الأعضاء', numeric: true, width: 120, drops: 2 },
  { key: 'permissions', label: 'الصلاحيات', numeric: true, width: 120, drops: 1 },
  { key: 'kind', label: 'النوع', stackRole: 'end', width: 200 },
];

/**
 * «الأدوار والصلاحيات» (association_docs#183): the roles grouped by the area of their work, the association's own last, each
 * with its members, its permissions (the implied ones counted) and whether it is still as defined. A search and four ready
 * lists narrow them. A row opens the role in the side window (`?open=<id>`), whose full-page icon opens `/roles/:id`, where
 * the permissions are edited. Who may only read the roles meets one line that says so.
 */
@Component({
  selector: 'app-roles-list-page',
  imports: [RouterLink, AmsButton, AmsCard, AmsCellTemplateDirective, AmsListFrame, AmsPageFrame, AmsPill, AmsQuickCreate, AmsTable, RoleForm, RoleRecord],
  templateUrl: './roles-list.html',
  styleUrl: './roles-list.scss',
})
export class RolesListPage {
  private readonly router = inject(Router);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly IdentityPermissions = IdentityPermissions;
  /** The open role, in the address (`?open=<id>`), so the link can be sent. */
  protected readonly opened = drawerParam();

  protected readonly roles = safeHttpResource<readonly RoleSummary[]>(() => '/api/roles');

  constructor() {
    inject(RoleWrites).onEach(() => this.roles.reload());
  }

  // ─── what narrows the list ────────────────────────────────────────────────────────────────
  protected readonly searchText = signal('');
  protected readonly list = signal<RoleList>('all');
  protected readonly narrowed = computed(() => !!this.searchText().trim() || this.list() !== 'all');
  private readonly found = computed(() => (this.roles.value() ?? []).filter((r) => arabicIncludes(`${this.label(r)} ${r.description ?? ''}`, this.searchText())));
  protected readonly lists = computed<readonly ReadyList<RoleList>[]>(() =>
    LISTS.map((l) => ({ key: l.key, label: l.label, count: this.roles.hasValue() ? this.found().filter(l.holds).length : null, on: l.key === this.list() })),
  );
  private readonly holds = computed(() => LISTS.find((l) => l.key === this.list())!.holds);
  protected readonly shown = computed(() => this.found().filter(this.holds()));
  protected readonly groups = computed(() =>
    ROLE_GROUPS.map((g) => ({ ...g, roles: this.shown().filter((r) => roleGroup(r) === g) })).filter((g) => g.roles.length > 0),
  );

  protected showAll(): void {
    this.searchText.set('');
    this.list.set('all');
  }

  // ─── the rows ─────────────────────────────────────────────────────────────────────────────
  protected readonly columns = COLUMNS;
  protected readonly kind = roleKind;
  protected readonly description = roleDescription;
  protected readonly rowId = (r: RoleSummary): string => r.id;
  protected readonly cellText = (r: RoleSummary, key: string): string => String(key === 'members' ? r.memberCount : r.permissionCount);
  protected label(r: RoleSummary): string {
    return roleLabel(r.name, r.nameAr);
  }

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly roleForm = viewChild(RoleForm);

  /** Its page is next: there its permissions are chosen, or what a copy brought is reviewed. */
  protected onCreated({ id, copy }: NewRole): void {
    this.showCreateForm.set(false);
    const failedCopy: FailedCopy | null = copy?.reason ? { roleId: id, from: copy.from, reason: copy.reason, stale: copy.stale } : null;
    // The page itself says that a copy failed.
    if (!failedCopy) this.toast.show(copy ? 'حُفظ الدور. راجع صلاحياته الآن.' : 'حُفظ الدور. اختر صلاحياته الآن.', 'success');
    void this.router.navigateByUrl(`/roles/${id}`, failedCopy ? { state: { failedCopy } } : undefined);
  }
}
