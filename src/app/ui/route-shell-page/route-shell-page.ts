import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { AmsEmpty } from '@ui/empty/empty';

interface RouteShellData {
  readonly title?: string;
  readonly message?: string;
}

/**
 * G8's five routed placeholders (departments, roles, permissions, lookups, settings) share this
 * one generic page rather than five near-identical components — real path, permission guard (on
 * the route, via `canMatch`), page header, empty state. One `ui/` component any feature can use
 * without crossing the boundary G1 enforces, parametrized entirely through route `data`.
 */
@Component({
  selector: 'ams-route-shell-page',
  imports: [AmsEmpty],
  template: `
    <div class="pagehead">
      <h1>{{ title() }}</h1>
    </div>
    <ams-empty [message]="message()" />
  `,
  styleUrl: './route-shell-page.scss',
})
export class AmsRouteShellPage {
  private readonly route = inject(ActivatedRoute);

  private readonly data = toSignal(this.route.data.pipe(map((d) => d as RouteShellData)), {
    initialValue: {} as RouteShellData,
  });

  protected readonly title = () => this.data().title ?? '';
  protected readonly message = () => this.data().message ?? 'هذه الشاشة قيد الإنشاء.';
}
