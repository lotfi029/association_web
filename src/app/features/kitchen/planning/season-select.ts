import { Component, computed, effect, inject, input, model, untracked } from '@angular/core';
import { of } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { SeasonsApiService } from '@data/kitchen/seasons-api.service';
import type { SeasonSummary } from '@data/kitchen/models/season.model';
import { ActiveSeasonStore } from '@data/reference/active-season.store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsField, FieldOption } from '@ui/field/field';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';

/**
 * KW2: the planning screens' season picker — the header kitchen's seasons (every kitchen in scope for «كل المطابخ»), newest
 * first. With `defaultActive` an empty value takes the header kitchen's Active season (else the first Active, else the
 * newest). `allowAll` adds «كل المواسم» (the empty value). Exposes the chosen season through `seasons()` for its host.
 */
@Component({
  selector: 'app-kitchen-season-select',
  imports: [AmsField],
  template: `<ams-field
    [label]="label()"
    kind="select"
    [optional]="allowAll()"
    [emptyLabel]="allowAll() ? 'كل المواسم' : 'اختر الموسم'"
    [options]="options()"
    [value]="value()"
    (valueChange)="value.set($any($event) ?? '')"
  />`,
})
export class SeasonSelect {
  private readonly api = inject(SeasonsApiService);
  private readonly scope = inject(ScopeStore);
  private readonly active = inject(ActiveSeasonStore);
  private readonly permissions = inject(PermissionService);

  readonly value = model('');
  readonly label = input('الموسم');
  readonly allowAll = input(false);
  readonly defaultActive = input(true);

  private readonly res = safeRxResource({
    params: () => ({ kitchenId: this.scope.selectedKitchenId(), can: this.permissions.has(KitchenPermissions.Seasons.View) }),
    // Zero 403: a caller without `Kitchen.Seasons.View` gets no season list.
    stream: ({ params }) => (params.can ? this.api.list({ kitchenId: params.kitchenId }) : of([])),
  });
  readonly seasons = computed<readonly SeasonSummary[]>(() =>
    [...(this.res.value() ?? [])].sort((a, b) => b.startDate.localeCompare(a.startDate)),
  );

  protected readonly options = computed<readonly FieldOption[]>(() => {
    const many = !this.scope.selectedKitchenId();
    return this.seasons().map((s) => ({
      value: s.id,
      label: `${s.nameAr}${many && s.kitchenNameAr ? ` — ${s.kitchenNameAr}` : ''} (${enumLabel('kitchenSeasonStatus', s.status)})`,
    }));
  });

  constructor() {
    effect(() => {
      const list = this.seasons();
      const current = untracked(this.value);
      if (!this.res.hasValue()) return;
      if (current && list.some((s) => s.id === current)) return;
      if (current && !list.some((s) => s.id === current)) {
        untracked(() => this.value.set(''));
      }
      if (!this.defaultActive() || list.length === 0) return;
      const headerActive = this.active.selected();
      const pick =
        (headerActive && list.find((s) => s.id === headerActive.id)) ||
        list.find((s) => s.status === 'Active') ||
        list[0];
      untracked(() => this.value.set(pick.id));
    });
  }
}
