import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import type { SeasonSummary } from '@data/kitchen/models/season.model';
import { SeasonsApiService } from '@data/kitchen/seasons-api.service';
import { ActiveSeasonStore } from '@data/reference/active-season.store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { SeasonBanner } from '../shared/season-banner';
import { kitchenPill } from '../shared/kitchen-pill';
import { SeasonDrawer } from './season-drawer';
import { KitchenListShell, countBy, matchesSearch, statusChips } from '../shared/kitchen-list-shell';
import { ENUM_LABELS } from '@util/enum-labels';
import type { KpiItem } from '@ui/kpi-row/kpi-row';
import { number } from '@core/format/format';
import { safeHttpResource } from '@util/safe-resource';

const STATUS_ORDER = ['Active', 'Planned', 'Closed', 'Cancelled'];

const COLUMNS: readonly TableColumn[] = [
  { key: 'code', label: 'الكود' },
  { key: 'name', label: 'الموسم' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'period', label: 'الفترة' },
  { key: 'status', label: 'الحالة' },
];

/**
 * W6 (SE-W W1, prototype v3.5 `vKSeasons`) — «مواسم المطبخ»: the header kitchen's seasons (every kitchen in scope for
 * «كل المطابخ»), «موسم جديد» (`Kitchen.Seasons.Manage`, starts «مخطط»), and the season drawer (`?open=`): edit / activate
 * a Planned season, sponsors, the close check with one action per blocker, close, and the link to R2.
 */
@Component({
  selector: 'app-seasons-list-page',
  imports: [AmsQuickCreate, AmsButton, AmsEmpty, AmsField, AmsPill, AmsTable, AmsCellTemplateDirective, SeasonBanner, SeasonDrawer, KitchenListShell],
  templateUrl: './seasons-list.html',
  styleUrl: './seasons.scss',
})
export class SeasonsListPage {
  private readonly api = inject(SeasonsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly activeSeasons = inject(ActiveSeasonStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly columns = COLUMNS;
  protected readonly statusPill = (status: string) => kitchenPill('kitchenSeasonStatus', status);
  protected readonly drawer = drawerParam();

  protected readonly seasons = safeHttpResource<readonly SeasonSummary[]>(() => {
    const kitchenId = this.scopeStore.selectedKitchenId();
    return kitchenId ? `/api/kitchen/seasons?kitchenId=${kitchenId}` : '/api/kitchen/seasons';
  });
  protected readonly search = signal('');
  protected readonly chip = signal('all');
  protected readonly all = computed(() => [...(this.seasons.value() ?? [])].sort((a, b) => b.startDate.localeCompare(a.startDate)));
  protected readonly rows = computed(() =>
    this.all().filter((r) => (this.chip() === 'all' || r.status === this.chip()) && matchesSearch(this.search(), r.nameAr, r.code, r.kitchenNameAr)),
  );
  protected readonly chips = computed(() =>
    statusChips(STATUS_ORDER, ENUM_LABELS.kitchenSeasonStatus, this.seasons.hasValue() ? countBy(this.all(), (r) => r.status) : null, this.chip()),
  );
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const all = this.all();
    const n = (s: string) => all.filter((r) => r.status === s).length;
    return [
      { key: 'active', label: 'مواسم نشطة', value: number(n('Active')) },
      { key: 'planned', label: 'مخططة', value: number(n('Planned')) },
      { key: 'closed', label: 'مغلقة', value: number(n('Closed')) },
    ];
  });

  protected readonly rowId = (row: SeasonSummary) => row.id;
  protected readonly cellText = (row: SeasonSummary, key: string): string => {
    switch (key) {
      case 'code':
        return row.code;
      case 'name':
        return row.nameAr;
      case 'kitchen':
        return row.kitchenNameAr ?? '—';
      case 'period':
        return `${formatDateOnly(row.startDate)} — ${formatDateOnly(row.endDate)}`;
      case 'status':
        return kitchenPill('kitchenSeasonStatus', row.status).label;
      default:
        return '';
    }
  };

  // ─── new season ───────────────────────────────────────────────────────────────────────────
  protected readonly showCreate = signal(false);
  protected readonly form = signal({ kitchenId: '', nameAr: '', startDate: '', endDate: '', description: '' });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .kitchenScope()
      .kitchens.filter((k) => this.scopeStore.canOperateKitchen(k.id))
      .map((k) => ({ value: k.id, label: k.nameAr })),
  );

  protected openCreate(): void {
    this.form.set({ kitchenId: this.scopeStore.selectedKitchenId() ?? this.kitchenOptions()[0]?.value ?? '', nameAr: '', startDate: '', endDate: '', description: '' });
    this.createError.set(null);
    this.showCreate.set(true);
  }

  protected setField(key: 'kitchenId' | 'nameAr' | 'startDate' | 'endDate' | 'description', value: string): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  protected async create(): Promise<void> {
    const f = this.form();
    if (!f.kitchenId || !f.nameAr.trim() || !f.startDate || !f.endDate) {
      this.createError.set('المطبخ والاسم والفترة حقول مطلوبة.');
      return;
    }
    if (f.endDate < f.startDate) {
      this.createError.set('تاريخ النهاية يجب أن يكون في تاريخ البداية أو بعده.');
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(
        this.api.create({ kitchenId: f.kitchenId, nameAr: f.nameAr.trim(), startDate: f.startDate, endDate: f.endDate, description: f.description.trim() || null }),
      );
      this.toast.show('أُنشئ الموسم «مخطط» — فعّله ليبدأ.', 'success');
      this.showCreate.set(false);
      this.seasons.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onChanged(): void {
    this.seasons.reload();
    this.activeSeasons.reload();
  }
}
