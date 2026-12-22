import { inject } from '@angular/core';
import { map } from 'rxjs';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { NeedsApiService } from './needs-api.service';

/** NWF: «الاحتياجات» (`needsNow`). FC W3: «قائمة الانتظار» — families, persons and need lines waiting (`GET /api/waiting-list/counts`, the list's own
 * gate `Inventory.Beneficiaries.View`). */
export function beneficiariesBadgeSources(): readonly NavBadgeSource[] {
  const needsApi = inject(NeedsApiService);
  return [
    // «الاحتياجات»: what the user can execute now, the count of the page's first tab.
    { key: 'needsNow', permission: [BeneficiariesPermissions.Beneficiaries.View, BeneficiariesPermissions.Needs.ViewMoney], load: () => needsApi.facets({}).pipe(map((f) => f.byTurn.Now)) },
    { key: 'waiting', permission: BeneficiariesPermissions.Beneficiaries.View, load: () => needsApi.waitingCounts().pipe(map((c) => c.total)) },
  ];
}
