import { Component, computed, DestroyRef, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { drawerParam } from '@core/router/drawer-param';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import type { NeedDto } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { safeRxResource } from '@util/safe-resource';
import { bulkActions, documentLink } from './need-actions';
import { FamilyWaits } from './family-waits';
import { NeedCreate } from './need-create';
import { NeedPressRunner } from './need-press';
import { NeedWindow } from './need-window';
import { NeedsTable } from './needs-table';

/**
 * NWF (05, family profile «الاحتياجات»): the family's needs on the shared `needs-table`, the create window (the family fixed;
 * the file's top opens it with `?new=need`) and the need window (`?open=<needId>`). Writes need
 * `Inventory.Beneficiaries.Update`; a merged family is read
 * only. A medical need never reaches a caller without Health (the server drops it). Slice B: the row's one-press button
 * (gated like its route), the bulk bar «تنفيذ» / «شراء» (when one selected need allows it), the per-need refusal
 * sentence, and «عرض في صفحة الاحتياجات» (the needs page filtered to this family, `?family=<id>`).
 * BRD: the same needs, presses and windows serve the file's «الآن» tab (`view="waiting"`).
 */
@Component({
  selector: 'app-family-needs-tab',
  imports: [AmsButton, AmsEmpty, AmsLoadError, AmsLoading, AmsMenuButton, FamilyWaits, NeedCreate, NeedWindow, NeedsTable, RouterLink],
  template: `
    @if (view() === 'waiting') {
      @if (needs.isLoading() && !needs.hasValue()) {
        <ams-loading />
      } @else if (needs.error()) {
        <ams-load-error message="تعذّر تحميل الاحتياجات." (retried)="needs.reload()" />
      } @else if (needs.hasValue()) {
        <app-family-waits
          [family]="family()"
          [needs]="needs.value()"
          [busy]="press.busy()"
          [canUpdate]="canEdit()"
          [canPress]="canPress()"
          [refusals]="refusals()"
          (opened)="drawer.open($event.id)"
          (completeRequested)="openCreate($event)"
          (pressRequested)="runPress($event.mode, [$event.need])"
        />
      }
    } @else {
    <div class="needs-actions">
      @if (ready().length) {
        <ams-button variant="secondary" [disabled]="press.busy()" (click)="runPress('execute', ready())" data-testid="need-execute-ready">تنفيذ الجاهز ({{ ready().length }})</ams-button>
      }
      <a class="linklike" routerLink="/beneficiaries/needs" [queryParams]="{ family: family().id, done: 1 }" data-testid="need-board-link">عرض في صفحة الاحتياجات</a>
    </div>
    @if (needs.isLoading() && !needs.hasValue()) {
      <ams-loading />
    } @else if (needs.error()) {
      <ams-load-error message="تعذّر تحميل الاحتياجات." (retried)="needs.reload()" />
    } @else if (needs.hasValue()) {
      <app-needs-table
        [needs]="needs.value()"
        scope="family"
        [selectable]="true"
        [(selectedIds)]="selected"
        [refusals]="refusals()"
        [busy]="press.busy()"
        [canUpdate]="canEdit()"
        (opened)="drawer.open($event.id)"
        (completeRequested)="openCreate($event)"
        (pressRequested)="runPress($event.mode, [$event.need])"
        (documentRequested)="openDocument($event)"
      >
        <div amsTableBulkActions class="needs-actions">
          @if (canPress() && bulk().execute) {
            <ams-button variant="secondary" [disabled]="press.busy()" (click)="runPress('execute', selectedRows())" data-testid="needs-bulk-execute">تنفيذ</ams-button>
          }
          @if (canPress() && bulk().buy) {
            <ams-button variant="secondary" [disabled]="press.busy()" (click)="runPress('buy', selectedRows())" data-testid="needs-bulk-buy">شراء</ams-button>
          }
          @if (canPress() && !bulk().execute && !bulk().buy) {
            <small class="muted">لا إجراء واحد يصلح لكل المحدد.</small>
          }
          <ams-menu-button label="تصدير" icon="download" variant="secondary" testId="needs-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run(selected(), $event)" />
        </div>
        <div amsTableEmpty>
          <ams-empty message="لا توجد احتياجات مسجَّلة لهذا المستفيد." />
        </div>
      </app-needs-table>
    }
    }

    <app-need-window
      #win
      [needId]="drawer.id()"
      [readOnly]="readOnly()"
      (closed)="drawer.close()"
      (changed)="onChanged()"
      (deleted)="drawer.close()"
      (editRequested)="openCreate($event)"
      (copyRequested)="openCreate(null, $event)"
      (expenseRequested)="openExpense($event)"
    />
    <app-need-create
      [(open)]="createOpen"
      [familyId]="family().id"
      [familyNameAr]="family().nameAr"
      [people]="people.value() ?? []"
      [tree]="tree.value() ?? []"
      [editing]="editing()"
      [copyOf]="copyOf()"
      (saved)="onSaved($event?.id ?? null)"
    />
  `,
  styleUrls: ['../family-shared.scss', './needs.scss'],
})
export class FamilyNeedsTab {
  private readonly api = inject(NeedsApiService);
  private readonly membersApi = inject(FamilyMembersApiService);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);

  readonly family = input.required<BeneficiarySummary>();
  readonly readOnly = input(false);
  /** BRD: «الآن» shows what the family waits for and what reached it (`family-waits`); «المساعدات» the whole table. */
  readonly view = input<'table' | 'waiting'>('table');
  readonly changed = output<void>();

  protected readonly drawer = drawerParam();
  private readonly win = viewChild<NeedWindow>('win');
  protected readonly canEdit = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update));

  protected readonly needs = safeRxResource({ params: () => this.family().id, stream: ({ params }) => this.api.familyNeeds(params) });
  protected readonly people = safeRxResource({ params: () => this.family().id, stream: ({ params }) => this.membersApi.list(params) });
  protected readonly tree = safeRxResource({ params: () => (this.canEdit() ? true : undefined), stream: () => this.api.pickerTree() });

  // ─── slice B: presses ─────────────────────────────────────────────────────────────────────────────────────────
  protected readonly press = inject(NeedPressRunner);
  private readonly has = (p: string): boolean => this.permissions.has(p);
  protected readonly canPress = computed(
    () => !this.readOnly() && ['Inventory.StockEntries.Create', 'Inventory.Lending.Manage', 'Inventory.PurchaseOrders.Manage', 'Finance.Transactions.Create'].some((p) => this.has(p)),
  );
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  /** EXP-B: «تصدير» of the ticked needs, for everyone who reads them. */
  protected readonly exporting = injectDocumentsExport('needs');
  protected readonly selectedRows = computed(() => (this.needs.hasValue() ? this.needs.value() : []).filter((n) => this.selected().has(n.id)));
  /** «تنفيذ الجاهز»: every need of the family the user can execute now. */
  protected readonly ready = computed(() => (this.canPress() && this.needs.hasValue() ? this.needs.value().filter((n) => n.turn === 'Now') : []));
  protected readonly bulk = computed(() => bulkActions(this.selectedRows(), this.has));
  protected readonly refusals = signal<Readonly<Record<string, string>>>({});

  /** The file's «احتياج جديد» (the page header) asks with `?new=need`; the window opens and the address is cleaned. */
  private readonly asked = drawerParam('new');
  private readonly openAsked = effect(() => {
    if (this.asked.id() !== 'need') return;
    this.asked.close();
    if (this.canEdit()) untracked(() => this.openCreate(null));
  });

  private late: ReturnType<typeof setTimeout> | undefined;
  private readonly stop = inject(DestroyRef).onDestroy(() => clearTimeout(this.late));

  protected async runPress(mode: 'execute' | 'buy', rows: readonly NeedDto[]): Promise<void> {
    if (!rows.length || this.readOnly()) return;
    const r = await this.press.run(mode, rows);
    if (!r) return;
    this.refusals.set(r.refused);
    this.selected.set(new Set(Object.keys(r.refused)));
    this.onChanged();
    // A need closes a moment after its document (the outbox), so the list is read once more.
    clearTimeout(this.late);
    this.late = setTimeout(() => this.onChanged(), 2000);
  }

  protected openDocument(n: NeedDto): void {
    const link = documentLink(n.completedByDocType, n.completedByDocId, this.has);
    if (link) void this.router.navigate([link.path], { queryParams: link.query ?? {} });
  }

  protected readonly createOpen = signal(false);
  protected readonly editing = signal<NeedDto | null>(null);

  protected readonly copyOf = signal<NeedDto | null>(null);

  protected openCreate(n: NeedDto | null, copyOf: NeedDto | null = null): void {
    this.editing.set(n);
    this.copyOf.set(copyOf);
    this.createOpen.set(true);
  }

  protected onSaved(createdId: string | null): void {
    this.onChanged();
    this.win()?.reload();
    if (createdId) this.drawer.open(createdId);
  }

  protected onChanged(): void {
    this.needs.reload();
    this.changed.emit();
  }

  /** «من المصروف»: the expense window on the money tab. */
  protected openExpense(lineId: string): void {
    void this.router.navigate(['/beneficiaries', this.family().id, 'money'], { queryParams: { expense: lineId } });
  }
}
