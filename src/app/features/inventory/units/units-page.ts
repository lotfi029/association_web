import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { UnitOfMeasureSummary } from '@data/inventory/models/inventory.model';
import { UnitsApiService } from '@data/inventory/units-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsPill } from '@ui/pill/pill';
import { ToastBus } from '@util/toast-bus';
import { UnitCreateDialog } from './unit-create-dialog';
import { safeHttpResource } from '@util/safe-resource';

/** CAT: «وحدات القياس» — its own tab (it shared a page with the categories until CAT). A unit belongs to a product,
 * never to a category; it decides whether the product's quantities accept fractions. */
@Component({
  selector: 'app-units-page',
  imports: [AmsButton, AmsCard, AmsPill, UnitCreateDialog],
  templateUrl: './units-page.html',
  styleUrl: './units-page.scss',
})
export class UnitsPage {
  private readonly api = inject(UnitsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;

  protected readonly units = safeHttpResource<readonly UnitOfMeasureSummary[]>(() => '/api/inventory/units-of-measure?includeInactive=true');
  protected readonly items = computed(() => this.units.value() ?? []);
  protected readonly createOpen = signal(false);
  protected readonly togglingId = signal<string | null>(null);

  protected async toggleActive(unit: UnitOfMeasureSummary): Promise<void> {
    this.togglingId.set(unit.id);
    try {
      await firstValueFrom(this.api.setActive(unit.id, !unit.isActive));
      this.units.reload();
      this.referenceStore.invalidateUnits(); // RVF: only what changed (invalidateAll reset the whole session mid-form)
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingId.set(null);
    }
  }
}
