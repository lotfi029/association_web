/** Whether the checkbox behind a `(change)` event is checked; false when the target is not an `<input>`. */
export function checkedOf(e: Event): boolean {
  return e.target instanceof HTMLInputElement && e.target.checked;
}

/** Brings the first thing a form refuses into sight: the button is at the window's foot, and what it is about may be above what a phone shows. */
export function showFirstProblem(form: Element): void {
  form.querySelector('[role="alert"], [data-field-error]')?.scrollIntoView?.({ block: 'center' });
}

/** The text of the `<input>` behind an `(input)` event; empty when the target is not an `<input>`. */
export function inputValue(e: Event): string {
  return e.target instanceof HTMLInputElement ? e.target.value : '';
}
