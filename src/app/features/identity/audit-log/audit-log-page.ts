import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { formatInstantCairo } from '@core/date/date';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { HrPermissions } from '@core/permissions/permissions';
import { type AuditLogItem, IdentitySettingsApiService } from '@data/identity/identity-settings-api.service';
import { auditRows } from '@util/audit-fields';
import { auditActionText, auditEntityLabel, auditModuleLabel } from '@util/audit-labels';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';

interface EmployeeOptionPage {
  readonly items: readonly { readonly id: string; readonly fullNameAr: string; readonly employeeNumber: string }[];
}

interface AuditPage {
  readonly items: readonly AuditLogItem[];
  readonly total: number;
}

/** What the log is narrowed to; `''` = not narrowed. */
interface AuditFilters {
  readonly actorId: string;
  readonly entityName: string;
  readonly from: string;
  readonly to: string;
}

const NO_FILTERS: AuditFilters = { actorId: '', entityName: '', from: '', to: '' };

/**
 * FIX-I3 — «سجل التغييرات» (`/settings?s=audit`, `Identity.Audit.View`, Admin only): the read-only audit log `GET
 * /api/audit` — who changed which record and when, newest first, 0-based paging with `X-Total-Count` (`PagingQuery`).
 * «تصفية» opens the filters in the side window: the employee who made the change (only with `HR.Employees.View`, that
 * list's own gate), the record kind (`/api/audit/entities`) and the dates; the log is read once they are confirmed. A row
 * opens its change in the side window, each field in Arabic with its value before and after (`util/audit-fields`). A
 * health row read without `Members.Health` shows the server's «بيانات صحية مخفية» only.
 */
@Component({
  selector: 'app-audit-log-page',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDateRange, AmsDialog, AmsField, AmsListFrame, AmsPageFrame, AmsPagedTable],
  providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }],
  templateUrl: './audit-log-page.html',
  styleUrl: './audit-log-page.scss',
})
export class AuditLogPage {
  private readonly api = inject(IdentitySettingsApiService);
  private readonly permissions = inject(PermissionService);

  /** What the log on screen is narrowed to; the four below are the window's fields. */
  private readonly filters = signal<AuditFilters>(NO_FILTERS);
  protected readonly filterCount = computed(() => {
    const f = this.filters();
    return [f.actorId, f.entityName, f.from || f.to].filter(Boolean).length;
  });
  protected readonly filtersOpen = signal(false);
  protected readonly actorId = signal('');
  protected readonly entityName = signal('');
  protected readonly from = signal('');
  protected readonly to = signal('');

  protected readonly paging = new PagingQuery(() => this.filters(), {
    firstPage: 0,
    total: (): number => this.page.value()?.total ?? 0,
    fit: true,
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
    params: () => {
      if (!this.paging.sizeReady()) return undefined;
      const f = this.filters();
      return {
        actorId: f.actorId || null,
        entityName: f.entityName || null,
        from: f.from || null,
        to: f.to || null,
        page: this.paging.page() - 1,
        pageSize: this.paging.pageSize(),
      };
    },
    stream: ({ params }) => this.api.auditLog(params),
  });

  /** The last page read stays on screen while the next one is on its way. */
  protected readonly shown = linkedSignal<AuditPage | undefined, AuditPage | undefined>({
    source: () => this.page.value(),
    computation: (now, previous) => now ?? previous?.value,
  });
  protected readonly rows = computed(() => this.shown()?.items ?? []);
  protected readonly totalCount = computed(() => this.shown()?.total ?? 0);

  protected readonly columns: readonly TableColumn[] = [
    { key: 'entity', label: 'السجل', stackRole: 'main', width: 200 }, // else a long employee's name cuts it
    { key: 'action', label: 'الإجراء' },
    { key: 'actor', label: 'بواسطة' },
    { key: 'at', label: 'الوقت' },
  ];

  protected readonly rowId = (r: AuditLogItem): string => r.id;

  protected readonly cellText = (r: AuditLogItem, key: string): string => {
    switch (key) {
      case 'at':
        return formatInstantCairo(r.atUtc);
      case 'actor':
        return r.actorNameAr ?? (r.actorId ? '—' : 'النظام');
      case 'action':
        return auditActionText(r.action, auditRows(r).length);
      case 'entity':
        return auditEntityLabel(r.entityName, r.module);
      case 'module':
        return auditModuleLabel(r.module);
      default:
        return '';
    }
  };

  protected readonly selected = signal<AuditLogItem | null>(null);
  protected readonly selectedTitle = computed(() => {
    const r = this.selected();
    return r ? this.cellText(r, 'entity') : '';
  });
  protected readonly changes = computed(() => {
    const r = this.selected();
    return r ? auditRows(r) : [];
  });

  /** The window opens on what is chosen now; nothing is read again until «عرض التغييرات». */
  protected openFilters(): void {
    const f = this.filters();
    this.actorId.set(f.actorId);
    this.entityName.set(f.entityName);
    this.from.set(f.from);
    this.to.set(f.to);
    this.filtersOpen.set(true);
  }

  protected applyFilters(): void {
    this.filters.set({ actorId: this.actorId(), entityName: this.entityName(), from: this.from(), to: this.to() });
    this.filtersOpen.set(false);
  }

  protected clearFilters(): void {
    this.filters.set(NO_FILTERS);
  }
}
