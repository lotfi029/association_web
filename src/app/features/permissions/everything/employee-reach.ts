import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, untracked } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { permissionCountAr } from '@util/permission-modules';
import { safeHttpResource } from '@util/safe-resource';
import { type ExceptionRules, exceptionRules } from '../exceptions/exception-rules';
import type { PermissionCatalogEntry, PermissionMap } from '../models/permission.model';

/**
 * How much a person can do in all, with the way to «كل ما يستطيع فعله» (association_docs#181): the last line of «الدخول
 * والأدوار» and of «الصلاحيات الخاصة». Both of its reads ask for managing exceptions, so it is only for who may do that. With
 * `rules` it reads nothing.
 */
@Component({
  selector: 'app-employee-reach',
  imports: [AmsLoadError, AmsLoading, AmsOpener],
  template: `
    @if (known()) {
      <div class="reach" data-testid="exceptions-can">
        <span>{{ can() }}</span>
        @if (showAll(); as show) {
          @if (count()) {
            <ams-opener (click)="show()" data-opens="all" testId="exceptions-all">عرضها كلها</ams-opener>
          }
        }
      </div>
    } @else if (failure(); as msg) {
      <ams-load-error [compact]="true" [message]="msg" (retried)="retry()" />
    } @else {
      <ams-loading [compact]="true" />
    }
  `,
  styleUrl: './employee-reach.scss',
})
export class EmployeeReach {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);

  readonly employee = input.required<string>();
  /** False: what the person holds does not work, as they have no sign-in. */
  readonly signsIn = input(true);
  /** Opens «كل ما يستطيع فعله» in the record around this line. */
  readonly showAll = input<(() => void) | null>(null);
  /** The person's rules, from a screen that has read them. */
  readonly rules = input<ExceptionRules | null>(null);
  /** Goes up when the person's roles may have changed: what they can do is then read again. */
  readonly asOf = input(0);

  private readonly catalog = safeHttpResource<readonly PermissionCatalogEntry[]>(() => (this.rules() ? undefined : '/api/permissions/catalog'));
  private readonly map = safeHttpResource<PermissionMap>(() => (this.rules() ? undefined : `/api/employees/${this.employee()}/permissions/map`));
  protected readonly known = computed(() => this.rules() ?? exceptionRules(this.catalog.value(), this.map.value(), (p) => this.permissions.has(p)));
  protected readonly failure = computed(() => {
    const error = this.map.error() ?? this.catalog.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'تعذّر تحميل الصلاحيات.';
  });

  protected readonly count = computed(() => this.known()?.working().length ?? 0);
  protected readonly can = computed(() => {
    if (!this.count()) return 'لا صلاحيات له في النظام الآن.';
    const all = permissionCountAr(this.count());
    return this.signsIn() ? `له ${all} من أدواره واستثناءاته.` : `في أدواره واستثناءاته ${all}، ولا تعمل ما دام بلا دخول.`;
  });

  constructor() {
    effect(() => {
      if (this.asOf()) untracked(() => this.map.reload());
    });
  }

  protected retry(): void {
    for (const read of [this.map, this.catalog]) if (read.error()) read.reload();
  }
}
