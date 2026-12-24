/** Whether the checkbox behind a `(change)` event is checked; false when the target is not an `<input>`. */
export function checkedOf(e: Event): boolean {
  return e.target instanceof HTMLInputElement && e.target.checked;
}
