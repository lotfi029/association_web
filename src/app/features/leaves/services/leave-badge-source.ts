import { inject } from '@angular/core';
import { map } from 'rxjs';
import { HrPermissions } from '@core/permissions/permissions';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';
import { LeaveApiService } from './leave-api.service';

/** M9 F12/C2: replaces the M8 version's own heavy `summary()` read (every leave row, summed
 * client-side) with `GET /api/leaves/requests?status=Pending&pageSize=1` — genuinely server-paged
 * and status-filterable, so `totalCount` alone is the badge count. */
export function leaveBadgeSource(): NavBadgeSource {
  const api = inject(LeaveApiService);
  return {
    key: 'leave',
    permission: HrPermissions.Leaves.View,
    load: () => api.list({ status: 'Pending', page: 0, pageSize: 1 }).pipe(map((page) => page.totalCount)),
  };
}
