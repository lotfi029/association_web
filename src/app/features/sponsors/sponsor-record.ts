import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, type Signal } from '@angular/core';
import { Router } from '@angular/router';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import type { SponsorListItem } from '@data/sponsors/sponsors-api.service';
import type { PillVariant } from '@ui/pill/pill';

/** What the list, the side window and the page of one sponsor say and do alike. */

/** One state for a sponsor: owing for earlier months comes before «نشط». */
export function sponsorState(s: SponsorListItem): { readonly label: string; readonly variant: PillVariant } {
  if (s.isLate) return { label: 'متأخر', variant: 'danger' };
  return s.isActive ? { label: 'نشط', variant: 'success' } : { label: 'غير نشط', variant: 'archived' };
}

/** No such sponsor: the server knows none by this id, or it is a vendor, who has a page of their own. */
export function sponsorMissing(error: unknown, sponsor: SponsorListItem | null): boolean {
  if (error) return error instanceof HttpErrorResponse && (error.status === 404 || error.status === 400);
  return sponsor?.supplierType === 'Vendor';
}

export interface SponsorActions {
  readonly canPay: Signal<boolean>;
  readonly canSponsor: Signal<boolean>;
  recordPayment(supplierId: string): void;
  newSponsorship(supplierId: string): void;
}

/** «تسجيل دفعة» and «كفالة جديدة» of one sponsor: each opens the sponsorships' own form with the sponsor already in it. A stopped
 * sponsor has them too, on the page and in the window alike. Call in an injection context. */
export function injectSponsorActions(): SponsorActions {
  const router = inject(Router);
  const permissions = inject(PermissionService);
  // `supplierId` is the one name both forms read.
  const start = (tab: string, supplierId: string) => void router.navigate(['/sponsorships'], { queryParams: { tab, new: '1', supplierId } });
  return {
    canPay: computed(() => permissions.has(BeneficiariesPermissions.SponsorPayments.Record)),
    canSponsor: computed(() => permissions.has(BeneficiariesPermissions.Sponsorships.Manage)),
    recordPayment: (supplierId) => start('payments', supplierId),
    newSponsorship: (supplierId) => start('sponsorships', supplierId),
  };
}
