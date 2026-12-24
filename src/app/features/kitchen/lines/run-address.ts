import { HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import { ToastBus } from '@util/toast-bus';
import { linePageUrl } from './line-address';

/** A run has no page (association_docs#89): its old address, `/kitchen/runs/<id>`, opens its line on it. The address does not
 * name the line, so the run is read first; one that cannot be read says why and lands on the lines. */
export const runInItsLine: CanActivateFn = (route) => {
  const router = inject(Router);
  const errors = inject(ErrorDisplayService);
  const toast = inject(ToastBus);
  return inject(KitchenRunsApiService)
    .run(route.paramMap.get('id')!)
    .pipe(
      map((run) => router.parseUrl(linePageUrl(run.lineId, 'log', run.id))),
      catchError((e: unknown) => {
        toast.show(e instanceof HttpErrorResponse ? errors.messageFor(e) : 'تعذّر فتح التشغيلة.', 'danger');
        return of(router.parseUrl('/kitchen/production?tab=lines'));
      }),
    );
};
