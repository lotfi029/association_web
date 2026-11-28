import { Component, computed, inject, signal } from '@angular/core';
import { formatInstantCairo } from '@core/date/date';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { HrPermissions } from '@core/permissions/permissions';
import { type AuditLogItem, IdentitySettingsApiService } from '@data/identity/identity-settings-api.service';
import { auditActionLabel, auditEntityKnown, auditEntityLabel, auditModuleLabel } from '@util/audit-labels';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';

interface EmployeeOptionPage {
  readonly items: readonly { readonly id: string; readonly fullNameAr: string; readonly employeeNumber: string }[];
}

/**
 * FIX-I3 — «سجل التغييرات» (Settings, `Identity.Audit.View`, Admin only): the read-only audit log `GET /api/audit` —
 * who changed which record and when, newest first, 0-based paging with `X-Total-Count` (`ams-paged-table`, 1-based on
 * screen through `PagingQuery`). Filters: the employee who made the change (only with `HR.Employees.View`, the list's own
 * gate), the record kind (`/api/audit/entities`) and one `ams-date-range`. A row opens its changed fields and values; a
 * health row read without `Members.Health` shows the server's «بيانات صحية مخفية» only. Field names and values are stored
 * data (Latin), shown `dir="ltr"`.
 */
@Component({
  selector: 'app-audit-log-page',
  imports: [AmsButton, AmsCard, AmsDialog, AmsEmpty, AmsField, AmsDateRange, AmsPagedTable, AmsCellTemplateDirective],
  templateUrl: './audit-log-page.html',
  styleUrl: './audit-log-page.scss',
})
export class AuditLogPage {
  private readonly api = inject(IdentitySettingsApiService);
  private readonly permissions = inject(PermissionService);

  protected readonly actorId = signal('');
  protected readonly entityName = signal('');
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly paging = new PagingQuery(() => [this.actorId(), this.entityName(), this.from(), this.to()], {
    firstPage: 0,
    total: (): number => this.page.value()?.total ?? 0,
  });

  protected readonly canPickActor = computed(() => this.permissions.has(HrPermissions.Employees.View));

  private readonly employees = safeHttpResource<EmployeeOptionPage>(() =>
    this.canPickActor() ? { url: '/api/employees', params: { page: 0, pageSize: 200, hasSystemAccess: 'true' } } : undefined,
  );

  private readonly entities = safeRxResource({ stream: () => this.api.auditEntities() });

  protected readonly actorOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الموظفين' },
    ...(this.employees.value()?.items ?? []).map((e) => ({ value: e.id, label: e.fullNameAr })),
  ]);

  protected readonly entityOptions = computed<readonly FieldOption[]>(() => {
    const seen = new Set<string>();
    const options: FieldOption[] = [{ value: '', label: 'كل السجلات' }];
    for (const e of this.entities.value() ?? []) {
      if (seen.has(e.entityName)) continue;
      seen.add(e.entityName);
      options.push({ value: e.entityName, label: `${auditEntityLabel(e.entityName, e.module)} · ${auditModuleLabel(e.module)}` });
    }
    return options;
  });

  protected readonly page = safeRxResource({
    params: () => ({
      actorId: this.actorId() || null,
      entityName: this.entityName() || null,
      from: this.from() || null,
      to: this.to() || null,
      page: this.paging.page() - 1,
      pageSize: this.paging.pageSize(),
    }),
    stream: ({ params }) => this.api.auditLog(params),
  });

  protected readonly rows = computed(() => this.page.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.page.value()?.total ?? 0);

  protected readonly columns: readonly TableColumn[] = [
    { key: 'at', label: 'الوقت' },
    { key: 'actor', label: 'بواسطة' },
    { key: 'action', label: 'الإجراء' },
    { key: 'entity', label: 'السجل' },
    { key: 'module', label: 'الوحدة' },
    { key: 'fields', label: 'الحقول المتغيرة', numeric: true },
  ];

  protected readonly rowId = (r: AuditLogItem): string => r.id;

  protected readonly cellText = (r: AuditLogItem, key: string): string => {
    switch (key) {
      case 'at':
        return formatInstantCairo(r.atUtc);
      case 'actor':
        return r.actorNameAr ?? (r.actorId ? '—' : 'النظام');
      case 'action':
        return auditActionLabel(r.action);
      case 'entity':
        return auditEntityLabel(r.entityName, r.module);
      case 'module':
        return auditModuleLabel(r.module);
      case 'fields':
        return r.redacted ? '—' : String(r.changedColumns.length);
      default:
        return '';
    }
  };

  protected readonly entityKnown = auditEntityKnown;
  protected readonly selected = signal<AuditLogItem | null>(null);
  protected readonly detailOpen = computed(() => this.selected() !== null);

  protected open(row: AuditLogItem): void {
    this.selected.set(row);
  }

  protected closeDetail(open: boolean): void {
    if (!open) this.selected.set(null);
  }

  protected json(value: unknown): string {
    return value == null ? '—' : JSON.stringify(value, null, 2);
  }

  protected title(r: AuditLogItem): string {
    return `${auditActionLabel(r.action)} ${auditEntityLabel(r.entityName, r.module)}`;
  }

  protected at(r: AuditLogItem): string {
    return formatInstantCairo(r.atUtc);
  }

  protected clearFilters(): void {
    this.actorId.set('');
    this.entityName.set('');
    this.from.set('');
    this.to.set('');
  }
}
