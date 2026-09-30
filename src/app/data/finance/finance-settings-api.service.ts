import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { FinanceSettingItem } from './models/finance-setting.model';

/**
 * W8. `/api/finance/settings` — `Finance.Infrastructure/Endpoints/FinanceLookupAndSettingEndpoints.cs`, under the
 * borrowed `Settings.View` / `Settings.Update`. One `PUT /{key} {value}` per key (no bulk update).
 */
@Injectable({ providedIn: 'root' })
export class FinanceSettingsApiService {
  private readonly http = inject(HttpClient);

  list() {
    return this.http.get<readonly FinanceSettingItem[]>('/api/finance/settings');
  }

  update(key: string, value: string) {
    return this.http.put<void>(`/api/finance/settings/${encodeURIComponent(key)}`, { value });
  }
}
