// PROTOTYPE - throwaway (branch prototype/sponsors-page), never merged. The app's own shell with only «الكفلاء» inside, no server:
// `npm run prototype`. The other pages of the menu answer that they are not part of it.
import { LocationStrategy } from '@angular/common';
import { HttpBackend, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { Component, inject, Injectable, provideAppInitializer } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, RouterLink, type Routes } from '@angular/router';
import { throwError } from 'rxjs';
import { App } from './app/app';
import { TokenStore } from './app/core/auth/token-store';
import { authInterceptor } from './app/core/http/auth.interceptor';
import { NAV_BADGE_SOURCES } from './app/core/nav/nav-badge-source';
import * as catalog from './app/core/permissions/permissions';
import { SponsorsPrototype } from './app/features/sponsors/prototype/sponsors-prototype';
import { HubPage } from './app/layout/hub/hub-page';
import { Shell } from './app/layout/shell/shell';

@Component({
  selector: 'app-outside',
  imports: [RouterLink],
  template: `<div style="padding: 48px; text-align: center"><h1>هذه الصفحة ليست جزءًا من النموذج</h1><p><a routerLink="/sponsors">العودة إلى «الكفلاء»</a></p></div>`,
})
class Outside {}

const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'sponsors' },
  { path: '', component: Shell, children: [{ path: 'sponsors', component: HubPage, data: { pageId: 'sponsors', loaders: { list: () => Promise.resolve(SponsorsPrototype) } } }, { path: '**', component: Outside }] },
];

const permissions = (): string[] => {
  const out: string[] = [];
  const walk = (v: unknown): void => void (typeof v === 'string' ? out.push(v) : v && typeof v === 'object' && Object.values(v).forEach(walk));
  Object.values(catalog).forEach(walk);
  return [...new Set(out)].filter((p) => p.includes('.'));
};
const part = (o: unknown): string => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** An invented person who may do everything, for the length of a day's work. */
function signIn(store: TokenStore): void {
  const until = Date.now() + 8 * 3_600_000;
  const claims = { sub: '00000000-0000-4000-8000-0000000000aa', email: 'name@example.org', name: 'محمود عبد الله', roles: ['Admin'], permissions: permissions(), exp: Math.floor(until / 1000) };
  const at = new Date(until).toISOString();
  store.set({ accessToken: `${part({ alg: 'none' })}.${part(claims)}.x`, accessTokenExpiresAt: at, sessionExpiresAt: at, mustChangePassword: false });
}

/** There is no server: every read answers that there is nothing. */
class NoServer implements HttpBackend {
  handle(req: Parameters<HttpBackend['handle']>[0]): ReturnType<HttpBackend['handle']> {
    return throwError(() => new HttpErrorResponse({ status: 404, url: req.url }));
  }
}

/** Inside a frame (the shared page) the address can't be changed: it is kept here. */
@Injectable()
class KeptAddress extends LocationStrategy {
  private readonly past: string[] = ['/sponsors'];
  private readonly told: ((e: PopStateEvent) => void)[] = [];
  path = (): string => this.past[this.past.length - 1];
  prepareExternalUrl = (internal: string): string => internal;
  getState = (): unknown => null;
  pushState = (_s: unknown, _t: string, url: string, query: string): void => void this.past.push(url + (query && !query.startsWith('?') ? `?${query}` : query));
  replaceState = (s: unknown, t: string, url: string, query: string): void => {
    this.past.pop();
    this.pushState(s, t, url, query);
  };
  back = (): void => {
    if (this.past.length > 1) this.past.pop();
    this.told.forEach((f) => f(new PopStateEvent('popstate')));
  };
  forward = (): void => undefined;
  onPopState = (f: (e: PopStateEvent) => void): void => void this.told.push(f);
  getBaseHref = (): string => '';
}

bootstrapApplication(App, {
  providers: [
    provideRouter(routes),
    provideHttpClient(withInterceptors([authInterceptor])),
    { provide: HttpBackend, useClass: NoServer },
    { provide: NAV_BADGE_SOURCES, useValue: [] },
    ...(document.querySelector('base')?.getAttribute('href') === './' ? [{ provide: LocationStrategy, useClass: KeptAddress }] : []),
    provideAppInitializer(() => signIn(inject(TokenStore))),
  ],
}).catch((err) => console.error(err));
