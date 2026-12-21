import { inject } from '@angular/core';
import { map } from 'rxjs';
import { totalCount } from '@util/server-paging';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { NeedsApiService } from './needs-api.service';

/** NWF: «الاحتياجات» (`needsAvailable`). FC W3: «قائمة الانتظار» — families, persons and need lines waiting (`GET /api/waiting-list/counts`, the list's own
 * gate `Inventory.Beneficiaries.View`). */
export function beneficiariesBadgeSources(): readonly NavBadgeSource[] {
  const needsApi = inject(NeedsApiService);
  return [
    // NWF N4/N5: «الاحتياجات» - Draft inventory needs available now with no document (the header's whole count).
    { key: 'needsAvailable', permission: BeneficiariesPermissions.Beneficiaries.View, load: () => needsApi.becameAvailable(0, 1).pipe(map((r) => totalCount(r.headers, r.body?.length ?? 0))) },
    { key: 'waiting', permission: BeneficiariesPermissions.Beneficiaries.View, load: () => needsApi.waitingCounts().pipe(map((c) => c.total)) },
  ];
}
