import { inject } from '@angular/core';
import { map } from 'rxjs';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { NeedsApiService } from './needs-api.service';

export function beneficiariesBadgeSources(): readonly NavBadgeSource[] {
  const needsApi = inject(NeedsApiService);
  return [
    // «الاحتياجات»: what the user can execute now, the count of the page's first tab.
    { key: 'needsNow', permission: [BeneficiariesPermissions.Beneficiaries.View, BeneficiariesPermissions.Needs.ViewMoney], load: () => needsApi.facets({}).pipe(map((f) => f.byTurn.Now)) },
  ];
}
