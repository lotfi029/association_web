import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { IdentityPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { arabicIncludes } from '@util/arabic-normalize';
import { roleLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import type { CreateRoleBody, RoleSummary } from '../models/role.model';
import { RoleRecord } from '../record/role-record';
import { ROLE_GROUPS, roleDescription, roleGroup, roleKind } from '../role-words';
import { RoleApiService } from '../services/role-api.service';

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
  { key: 'members', label: 'الأعضاء', numeric: true, width: 120 },
  { key: 'permissions', label: 'الصلاحيات', numeric: true, width: 120 },
  { key: 'kind', label: 'النوع', stackRole: 'end', width: 200 },
];

interface CreateFormModel {
  name: string;
  nameAr: string;
  description: string;
}

const EMPTY_FORM: CreateFormModel = { name: '', nameAr: '', description: '' };

/**
 * «الأدوار والصلاحيات» (association_docs#183): the roles grouped by the area of their work, the association's own last, each
 * with its members, its permissions (the implied ones counted) and whether it is still as defined. A search and four ready
 * lists narrow them. A row opens the role in the side window (`?open=<id>`), whose full-page icon opens `/roles/:id`, where
 * the permissions are edited. Who may only read the roles meets one line that says so.
 */
@Component({
  selector: 'app-roles-list-page',
  imports: [RouterLink, AmsButton, AmsCard, AmsCellTemplateDirective, AmsField, AmsListFrame, AmsPill, AmsQuickCreate, AmsTable, RoleRecord],
  templateUrl: './roles-list.html',
  styleUrl: './roles-list.scss',
})
export class RolesListPage {
  private readonly api = inject(RoleApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly IdentityPermissions = IdentityPermissions;
  /** The open role, in the address (`?open=<id>`), so the link can be sent. */
  protected readonly opened = drawerParam();

  protected readonly roles = safeHttpResource<readonly RoleSummary[]>(() => '/api/roles');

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
  protected readonly createForm = signal<CreateFormModel>(EMPTY_FORM);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    if (!f.name.trim()) {
      this.createError.set('رمز الدور مطلوب.');
      return;
    }
    const body: CreateRoleBody = {
      name: f.name.trim(),
      nameAr: f.nameAr.trim() || null,
      description: f.description.trim() || null,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(body));
      this.toast.show('تم إنشاء الدور.', 'success');
      this.showCreateForm.set(false);
      this.createForm.set(EMPTY_FORM);
      // A new role starts with an empty permission set (FR-ROL-002): its page, where they are given, is next.
      await this.router.navigateByUrl(`/roles/${id}`);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }
}
