import { HttpContext, HttpContextToken } from '@angular/common/http';

/** The page sends this request by itself, not the person: a refused one is not a reason to renew the session or to end it
 * (`auth.interceptor.ts`). What the person does next is. */
export const SESSION_NEUTRAL = new HttpContextToken<boolean>(() => false);

export const sessionNeutral = (): HttpContext => new HttpContext().set(SESSION_NEUTRAL, true);
