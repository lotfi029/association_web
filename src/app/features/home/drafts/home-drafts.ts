import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError } from '@ui/load-state/load-state';
import { mediaSignal, PHONE_QUERY } from '@util/media';
import { safeResource } from '@util/safe-resource';
import { type DraftNames, newestFirst } from './draft';
import { draftKinds } from './my-drafts';

/** How many show before «عرض الباقي». */
const NEWEST = 3;

/** A name that is not in: «—» for whoever has a way to read it, nothing for the others. */
const nameOr = (readable: boolean, name: string | undefined): string | undefined => name ?? (readable ? '—' : undefined);

/**
 * «أكمل ما بدأته»: the person's own documents still in draft, the newest three, each a link to where it is finished; the
 * rest open in place, since they are of eight kinds, each with a list of its own. Nothing at all when there are none.
 */
@Component({
  selector: 'app-home-drafts',
  imports: [NgTemplateOutlet, RouterLink, AmsButton, AmsIcon, AmsLoadError],
  templateUrl: './home-drafts.html',
  styleUrl: './home-drafts.scss',
  // Leaves no gap where it stands while there is nothing to show.
  host: { '[hidden]': '!shown()' },
})
export class HomeDrafts {
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);

  private readonly kinds = draftKinds().map((kind) =>
    safeResource({
      params: () => (kind.mayRead() ? (this.permissions.employeeId() ?? undefined) : undefined),
      loader: ({ params: me, abortSignal }) => kind.read(me, () => !abortSignal.aborted),
    }),
  );

  protected readonly drafts = computed(() => this.kinds.flatMap((k) => k.value() ?? []).sort(newestFirst(todayCairo())));
  protected readonly newest = computed(() => this.drafts().slice(0, NEWEST));
  protected readonly rest = computed(() => this.drafts().slice(NEWEST));
  protected readonly open = signal(false);
  protected readonly failed = computed(() => this.kinds.some((k) => k.error()));
  protected readonly shown = computed(() => this.drafts().length > 0 || this.failed());

  protected readonly phone = mediaSignal(PHONE_QUERY);
  protected readonly date = formatDateOnly;
  protected readonly names: DraftNames = {
    supplier: (id) => nameOr(this.reference.canLookupSuppliers(), this.reference.suppliers().get(id)?.nameAr),
    family: (id) => nameOr(this.reference.canNameBeneficiaries(), this.reference.beneficiaries().get(id)?.fullNameAr),
    warehouse: (id) => nameOr(this.reference.canNameWarehouses(), this.reference.warehouses().get(id)?.nameAr),
  };

  constructor() {
    effect(() => {
      const onScreen = this.open() ? this.drafts() : this.newest();
      this.reference.resolveSuppliers(onScreen.flatMap((d) => d.supplierId ?? []));
      this.reference.resolveBeneficiaries(onScreen.flatMap((d) => d.familyId ?? []));
      this.reference.resolveWarehouses(onScreen.flatMap((d) => d.targetWarehouseId ?? []));
    });
  }

  protected retry(): void {
    for (const k of this.kinds) if (k.error()) k.reload();
  }
}
