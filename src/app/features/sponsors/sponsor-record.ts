import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, type Signal } from '@angular/core';
import { Router } from '@angular/router';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import type { SponsorListItem } from '@data/sponsors/sponsors-api.service';
import type { PillVariant } from '@ui/pill/pill';

/** What the list, the side window and the page of one sponsor say and do alike. */

export interface SponsorState {
  readonly label: string;
  readonly variant: PillVariant;
}

/** What is said of a sponsor, the first thing first. Late is the server's word (`isLate`): any due past its grace, of this month too. */
export function sponsorStates(s: SponsorListItem): readonly [SponsorState, ...SponsorState[]] {
  const active: SponsorState = s.isActive ? { label: 'نشط', variant: 'success' } : { label: 'غير نشط', variant: 'archived' };
  if (!s.isLate) return [active];
  const late: SponsorState = { label: 'متأخر', variant: 'danger' };
  return s.isActive ? [late] : [late, active];
}

/** No such sponsor: the server knows none by this id, or it is a vendor, who has a page of their own. */
export function sponsorMissing(error: unknown, sponsor: SponsorListItem | null): boolean {
  if (error) return error instanceof HttpErrorResponse && (error.status === 404 || error.status === 400);
  return sponsor?.supplierType === 'Vendor';
}

export interface SponsorActions {
  readonly canPay: Signal<boolean>;
  readonly canSponsor: Signal<boolean>;
  recordPayment(): void;
  newSponsorship(): void;
}

/** «تسجيل دفعة» and «كفالة جديدة» of the sponsor on screen (null while there is none): each opens the sponsorships' own form with the
 * sponsor already in it, so it takes the permission of that page too. The API refuses both for a stopped sponsor. Call in an injection
 * context. */
export function injectSponsorActions(sponsor: () => SponsorListItem | null): SponsorActions {
  const router = inject(Router);
  const permissions = inject(PermissionService);
  const { Sponsorships, SponsorPayments } = BeneficiariesPermissions;
  const may = (permission: string) => computed(() => !!sponsor()?.isActive && permissions.has(Sponsorships.View) && permissions.has(permission));
  // `supplierId` is the one name both forms read.
  const start = (tab: string) => void router.navigate(['/sponsorships'], { queryParams: { tab, new: '1', supplierId: sponsor()?.id } });
  return {
    canPay: may(SponsorPayments.Record),
    canSponsor: may(Sponsorships.Manage),
    recordPayment: () => start('payments'),
    newSponsorship: () => start('sponsorships'),
  };
}
