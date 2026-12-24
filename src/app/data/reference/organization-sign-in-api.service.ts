import { HttpBackend, HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

/** `Hr.Contracts.Organization.OrganizationSignIn` - all that the sign-in panel may say. */
export interface OrganizationSignIn {
  readonly name: string;
  readonly line1: string | null;
  readonly line2: string | null;
  readonly address: string | null;
  readonly phone: string | null;
  readonly registrationNo: string | null;
}

/**
 * The one public read (association_docs#80). It uses `HttpBackend` directly, past every interceptor: it carries no token,
 * and its failure never renews a session, signs anyone out or moves the person to another screen.
 */
@Injectable({ providedIn: 'root' })
export class OrganizationSignInApiService {
  private readonly http = new HttpClient(inject(HttpBackend));

  get(): Observable<OrganizationSignIn> {
    return this.http.get<OrganizationSignIn>('/api/organization/sign-in');
  }
}
