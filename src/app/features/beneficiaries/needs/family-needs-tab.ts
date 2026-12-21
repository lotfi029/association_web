import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { drawerParam } from '@core/router/drawer-param';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import type { NeedDto } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { safeRxResource } from '@util/safe-resource';
import { NeedCreate } from './need-create';
import { NeedWindow } from './need-window';
import { NeedsTable } from './needs-table';

/**
 * NWF (05, family profile «الاحتياجات»): the family's needs on the shared `needs-table`, «إضافة احتياج» (the family
 * fixed) and the need window (`?open=<needId>`). Writes need `Inventory.Beneficiaries.Update`; a merged family is read
 * only. A medical need never reaches a caller without Health (the server drops it). Slice B adds the one-press actions,
 * the bulk bar and «عرض في صفحة الاحتياجات».
 */
@Component({
  selector: 'app-family-needs-tab',
  imports: [AmsButton, AmsEmpty, NeedCreate, NeedWindow, NeedsTable],
  template: `
    @if (canEdit()) {
      <div class="needs-actions">
        <ams-button variant="primary" size="sm" (click)="openCreate(null)" data-testid="need-add">+ إضافة احتياج</ams-button>
      </div>
    }
    @if (needs.error()) {
      <p class="muted" role="alert">
        تعذّر تحميل الاحتياجات.
        <button type="button" class="linklike" (click)="needs.reload()">إعادة المحاولة</button>
      </p>
    } @else if (needs.hasValue()) {
      <app-needs-table [needs]="needs.value()" scope="family" (opened)="drawer.open($event.id)" (completeRequested)="openCreate($event)">
        <div amsTableEmpty>
          <ams-empty message="لا توجد احتياجات مسجَّلة لهذا المستفيد." />
        </div>
      </app-needs-table>
    } @else {
      <p class="muted">جارٍ التحميل…</p>
    }

    <app-need-window
      #win
      [needId]="drawer.id()"
      [readOnly]="readOnly()"
      (closed)="drawer.close()"
      (changed)="onChanged()"
      (deleted)="drawer.close()"
      (editRequested)="openCreate($event)"
      (expenseRequested)="openExpense($event)"
    />
    <app-need-create
      [(open)]="createOpen"
      [familyId]="family().id"
      [familyNameAr]="family().nameAr"
      [people]="people.value() ?? []"
      [tree]="tree.value() ?? []"
      [editing]="editing()"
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
  readonly changed = output<void>();

  protected readonly drawer = drawerParam();
  private readonly win = viewChild<NeedWindow>('win');
  protected readonly canEdit = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update));

  protected readonly needs = safeRxResource({ params: () => this.family().id, stream: ({ params }) => this.api.familyNeeds(params) });
  protected readonly people = safeRxResource({ params: () => this.family().id, stream: ({ params }) => this.membersApi.list(params) });
  protected readonly tree = safeRxResource({ params: () => (this.canEdit() ? true : undefined), stream: () => this.api.pickerTree() });

  protected readonly createOpen = signal(false);
  protected readonly editing = signal<NeedDto | null>(null);

  protected openCreate(n: NeedDto | null): void {
    this.editing.set(n);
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
