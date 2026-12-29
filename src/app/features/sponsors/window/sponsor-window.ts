import { Component, computed, inject, input, output } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { SponsorsApiService, type SponsorListItem } from '@data/sponsors/sponsors-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsDate } from '@ui/date/date';
import { AmsDrawer, type DrawerChip } from '@ui/drawer/drawer';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { countAr } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { paymentStatusVariant, spnLabel, sponsorshipStatusVariant } from '../engine/spn-shared';
import { injectSponsorActions, sponsorMissing, sponsorState } from '../sponsor-record';

/** The payments it shows; the page of the sponsor has them all. */
const LAST_PAYMENTS = 5;

/**
 * association_docs#270: a sponsor beside their list (`?open=`) - how to reach them, what is due, their sponsorships and last
 * payments. «فتح كصفحة» opens their page. Without `Beneficiaries.Sponsorships.View` it shows, and asks for, no money at all.
 */
@Component({
  selector: 'app-sponsor-window',
  imports: [RouterLink, AmsButton, AmsContactLinks, AmsDate, AmsDrawer, AmsEmpty, AmsLoadError, AmsLoading, AmsPill],
  templateUrl: './sponsor-window.html',
  styleUrl: './sponsor-window.scss',
})
export class SponsorWindow {
  private readonly api = inject(SponsorsApiService);
  private readonly spn = inject(SpnApiService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  protected readonly actions = injectSponsorActions();
  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly sponsorshipVariant = sponsorshipStatusVariant;
  protected readonly paymentVariant = paymentStatusVariant;

  readonly sponsorId = input.required<string | null>();
  /** The list's own row, shown at once; a sponsor who is not in the list is read. */
  readonly row = input<SponsorListItem | null>(null);
  readonly closed = output<void>();

  protected readonly canMoney = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.View));

  protected readonly detail = safeRxResource({
    params: () => (this.row() ? undefined : (this.sponsorId() ?? undefined)),
    stream: ({ params }) => this.api.get(params),
  });
  private readonly found = computed(() => this.row() ?? (this.detail.hasValue() ? this.detail.value() : null));
  protected readonly missing = computed(() => !this.row() && sponsorMissing(this.detail.error(), this.found()));
  protected readonly sponsor = computed(() => (this.missing() ? null : this.found()));

  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const s = this.sponsor();
    if (!s) return [];
    const state = sponsorState(s);
    return [{ label: state.label, tone: state.variant }, ...(s.sponsorsKitchen ? [{ label: 'يرعى المطبخ' }] : [])];
  });
  protected readonly meta = computed(() => {
    const s = this.sponsor();
    if (!s) return null;
    const type = enumLabel('supplierType', s.supplierType);
    return s.contactPerson ? `${type} · مسؤول التواصل: ${s.contactPerson}` : type;
  });

  /** The sponsor whose sponsorships and payments are asked for: nobody without the permission of both reads. */
  private readonly asked = computed(() => (this.canMoney() ? this.sponsor()?.id : undefined));
  protected readonly sponsorships = safeRxResource({ params: () => this.asked(), stream: ({ params }) => this.spn.sponsorships({ supplierId: params, page: 0, pageSize: 500 }) });
  protected readonly payments = safeRxResource({ params: () => this.asked(), stream: ({ params }) => this.spn.payments({ supplierId: params, page: 0, pageSize: LAST_PAYMENTS }) });
  protected readonly morePayments = computed(() => (this.payments.hasValue() ? this.payments.value().totalCount > LAST_PAYMENTS : false));
  protected families(n: number): string {
    return n ? countAr(n, 'أسرة واحدة', 'أسرتان', 'أسر', 'أسرة') : 'بلا أسر';
  }

  /** This list (its filters and page, the window closed), for the page to come back to. */
  protected readonly back = computed(() => {
    this.sponsorId();
    const list = this.router.parseUrl(this.router.url);
    delete list.queryParams['open'];
    return { returnUrl: list.toString() };
  });
  protected readonly pageLink = computed(() => {
    const id = this.sponsorId();
    return id && !this.missing() ? this.router.serializeUrl(this.router.createUrlTree(['/sponsors', id], { queryParams: this.back() })) : null;
  });
}
