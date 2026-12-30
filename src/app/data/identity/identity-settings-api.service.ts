import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';

/** FIX-I3: one `shared.audit_logs` row as `GET /api/audit` returns it (API `Hr.Contracts/Audit/AuditContracts.cs`). */
export interface AuditLogItem {
  readonly id: string;
  readonly atUtc: string;
  /** `Created` / `Updated` / `Deleted`. */
  readonly action: string;
  readonly module: string | null;
  readonly entityName: string;
  readonly entityId: string | null;
  readonly actorId: string | null;
  readonly actorNameAr: string | null;
  readonly changedColumns: readonly string[];
  readonly oldValues: unknown;
  readonly newValues: unknown;
  /** A sensitive health row read without `Members.Health`: no column, no value, only `redactedLabel`. */
  readonly redacted: boolean;
  readonly redactedLabel: string | null;
  readonly requestMethod: string | null;
  readonly requestPath: string | null;
}

export interface AuditEntityOption {
  readonly entityName: string;
  readonly module: string | null;
}

export interface AuditLogFilter {
  readonly actorId: string | null;
  readonly entityName: string | null;
  readonly from: string | null;
  readonly to: string | null;
  /** 0-based (the API's wire base). */
  readonly page: number;
  readonly pageSize: number;
}

/** FIX-I4: the seven `Security.Password*` settings (`GET|PUT /api/settings/password-policy`). */
export interface PasswordPolicy {
  readonly minLength: number;
  readonly requireUppercase: boolean;
  readonly requireLowercase: boolean;
  readonly requireDigit: boolean;
  readonly requireSymbol: boolean;
  /** 0 = never expires. */
  readonly maxAgeDays: number;
  /** 0 = no reuse check. */
  readonly historyCount: number;
  readonly modifiedAt?: string | null;
  readonly modifiedByNameAr?: string | null;
}

export type PasswordPolicyUpdate = Omit<PasswordPolicy, 'modifiedAt' | 'modifiedByNameAr'>;

/** `Hr.Contracts/Settings/ExceptionNoticeContracts.cs`. */
export interface ExceptionNotice {
  readonly days: number;
}

/**
 * FIX-I3 / I4: the Settings tabs «سجل التغييرات» (`Identity.Audit.View`) and «سياسة كلمة المرور» (`Settings.View` /
 * `Settings.Update`) — API `AuditEndpoints` and `PasswordPolicyEndpoints`.
 */
@Injectable({ providedIn: 'root' })
export class IdentitySettingsApiService {
  private readonly http = inject(HttpClient);

  /** The page and `X-Total-Count`. */
  auditLog(f: AuditLogFilter) {
    let params = new HttpParams().set('page', f.page).set('pageSize', f.pageSize);
    if (f.actorId) params = params.set('actorId', f.actorId);
    if (f.entityName) params = params.set('entityName', f.entityName);
    if (f.from) params = params.set('from', f.from);
    if (f.to) params = params.set('to', f.to);
    return this.http
      .get<readonly AuditLogItem[]>('/api/audit', { params, observe: 'response' })
      .pipe(map((r) => ({ items: r.body ?? [], total: Number(r.headers.get('X-Total-Count') ?? r.body?.length ?? 0) })));
  }

  auditEntities() {
    return this.http.get<readonly AuditEntityOption[]>('/api/audit/entities');
  }

  passwordPolicy() {
    return this.http.get<PasswordPolicy>('/api/settings/password-policy');
  }

  savePasswordPolicy(body: PasswordPolicyUpdate) {
    return this.http.put<void>('/api/settings/password-policy', body);
  }

  /** How many days before its end an exception is said to end soon. `Notifications.Settings.Manage`. */
  exceptionNotice() {
    return this.http.get<ExceptionNotice>('/api/settings/exception-notice');
  }

  saveExceptionNotice(body: ExceptionNotice) {
    return this.http.put<void>('/api/settings/exception-notice', body);
  }
}
