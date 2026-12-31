import { HttpEventType, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { finalize, tap } from 'rxjs';
import { Saves } from '@util/saves';
import { SESSION_NEUTRAL } from './session-neutral';

/** Tells `Saves` of every call that writes. The first interceptor, so that a call which renews the session on its way is one. What the page
 * sends by itself is nobody's work. */
export const savesInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || !req.url.startsWith('/api/') || req.url === '/api/auth/refresh' || req.context.get(SESSION_NEUTRAL)) return next(req);
  const saves = inject(Saves);
  saves.began();
  return next(req).pipe(
    tap((event) => {
      if (event.type === HttpEventType.Response) saves.wentThrough();
    }),
    finalize(() => saves.ended()),
  );
};
