import { HttpErrorResponse } from '@angular/common/http';
import type { ErrorDisplayService } from './error-display.service';

export interface FieldRefusals<F extends string> {
  /** The server's sentence, by the field it is about. */
  readonly wrong: Partial<Record<F, string>>;
  /** What no field of the form is to blame for; null when there is nothing left to say. */
  readonly refusal: string | null;
}

/**
 * A refused save, said beside the fields it is about (association_docs#236). `fields` names the form's field for each error code
 * (`"Item.UomLocked"`) and for each property of the request that the server checks (`"NameAr"`). The sentence is always the server's own.
 */
export function fieldRefusals<F extends string>(error: unknown, display: ErrorDisplayService, fields: Readonly<Record<string, F>>): FieldRefusals<F> {
  if (!(error instanceof HttpErrorResponse)) return { wrong: {}, refusal: 'تعذّر الحفظ.' };
  const problem = display.problemOf(error);
  const checks = Object.entries(problem?.errors ?? {});
  const wrong: Partial<Record<F, string>> = {};
  if (!checks.length) {
    const field = problem ? fields[problem.title] : undefined;
    if (!field) return { wrong, refusal: display.messageFor(error) };
    wrong[field] = display.messageFor(error);
    return { wrong, refusal: null };
  }
  const rest: string[] = [];
  for (const [property, said] of checks) {
    const field = fields[property];
    if (field) wrong[field] = said.join(' ');
    else rest.push(...said);
  }
  return { wrong, refusal: rest.length ? [...new Set(rest)].join(' ') : null };
}
