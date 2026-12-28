import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsField } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { PERMISSION_MODULES, permissionMatches, permissionModuleAr } from '@util/permission-modules';
import { safeHttpResource } from '@util/safe-resource';
import { exceptionRules, permissionCountAr } from '../exceptions/exception-rules';
import type { PermissionCatalogEntry, PermissionMap } from '../models/permission.model';

interface Row {
  readonly permission: string;
  readonly label: string;
  readonly from: string;
}

/**
 * «كل ما يستطيع فعله» of a person (association_docs#181): first what is denied to them, then each permission that works for
 * them, by module, with what it comes from. It only reads. The record around it draws the title and the way back, and opens
 * it only for who may manage exceptions, as both of its reads ask for that.
 */
@Component({
  selector: 'app-employee-everything',
  imports: [AmsField, AmsLoadError, AmsLoading],
  templateUrl: './employee-everything.html',
  styleUrl: './employee-everything.scss',
  host: { 'data-testid': 'employee-everything' },
})
export class EmployeeEverything {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);

  readonly employee = input.required<string>();
  /** False: what the person holds does not work, as they have no sign-in. */
  readonly signsIn = input(true);

  private readonly catalog = safeHttpResource<readonly PermissionCatalogEntry[]>(() => '/api/permissions/catalog');
  private readonly map = safeHttpResource<PermissionMap>(() => `/api/employees/${this.employee()}/permissions/map`);
  protected readonly failure = computed(() => {
    const error = this.map.error() ?? this.catalog.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'تعذّر تحميل الصلاحيات.';
  });
  protected retry(): void {
    for (const read of [this.map, this.catalog]) if (read.error()) read.reload();
  }

  /** Null until both reads are here. */
  protected readonly rules = computed(() => exceptionRules(this.catalog.value(), this.map.value(), (p) => this.permissions.has(p)));
  protected readonly countAr = permissionCountAr;
  protected readonly total = computed(() => this.rules()?.working().length ?? 0);

  protected readonly denied = computed(() =>
    (this.rules()?.denials() ?? []).map(({ entry, stops }) => ({
      permission: entry.permission,
      label: entry.labelAr,
      stops: stops.map((s) => `«${s.labelAr}»`).join('، '),
    })),
  );

  protected readonly search = signal('');
  /** What the search finds, in the order of the pages' modules; a module that this page does not know yet comes last. */
  protected readonly modules = computed(() => {
    const rules = this.rules();
    if (!rules) return [];
    const byModule = new Map<string, Row[]>(PERMISSION_MODULES.map((m) => [m.label, []]));
    for (const one of rules.working()) {
      if (!permissionMatches(one.entry, this.search())) continue;
      const module = permissionModuleAr(one.entry);
      const row = { permission: one.entry.permission, label: one.entry.labelAr, from: rules.comesFrom(one) };
      byModule.set(module, [...(byModule.get(module) ?? []), row]);
    }
    return [...byModule].map(([label, rows]) => ({ label, rows })).filter((m) => m.rows.length > 0);
  });
}
