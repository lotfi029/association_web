import { HttpBackend, HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { TokenStore } from '@core/auth/token-store';
import type { PasswordPolicyUpdate } from './identity-settings-api.service';

/** `Hr.Contracts.Auth.PasswordRules`: the saved rules a new password must meet. */
export type PasswordRules = Omit<PasswordPolicyUpdate, 'maxAgeDays'>;

/**
 * `GET /api/auth/password-rules`: any signed-in person, also one who must change their password first. It uses
 * `HttpBackend` directly, past every interceptor, and carries the token itself: the rules are only a help, so a failed
 * read never renews a session, signs anyone out or moves the person to another screen. Ask only while a token is held.
 */
@Injectable({ providedIn: 'root' })
export class PasswordRulesApiService {
  private readonly http = new HttpClient(inject(HttpBackend));
  private readonly tokenStore = inject(TokenStore);

  get(): Observable<PasswordRules> {
    return this.http.get<PasswordRules>('/api/auth/password-rules', { headers: { Authorization: `Bearer ${this.tokenStore.accessToken()}` } });
  }
}
