import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { PasswordPolicySettings } from '../models/password-policy.model';

/** H6 — `GET`/`PUT /api/policy/password`, gated `Identity.PasswordPolicy.View`/`.Update`
 * (`PolicyEndpoints.cs`, read verbatim — its own comment notes this is the API's H7, not H6; a
 * naming mismatch between the two repos' session numbering, not a route difference). */
@Injectable({ providedIn: 'root' })
export class PasswordPolicyApiService {
  private readonly http = inject(HttpClient);

  get() {
    return this.http.get<PasswordPolicySettings>('/api/policy/password');
  }

  update(settings: PasswordPolicySettings) {
    return this.http.put<void>('/api/policy/password', settings);
  }
}
