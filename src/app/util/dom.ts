/** Whether the checkbox behind a `(change)` event is checked; false when the target is not an `<input>`. */
export function checkedOf(e: Event): boolean {
  return e.target instanceof HTMLInputElement && e.target.checked;
}

/** The text of the `<input>` behind an `(input)` event; empty when the target is not an `<input>`. */
export function inputValue(e: Event): string {
  return e.target instanceof HTMLInputElement ? e.target.value : '';
}
