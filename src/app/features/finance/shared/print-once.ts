/**
 * FRD correction 6: «طباعة الإيصال» prints a document once per request. `next(wanted, id)` answers whether to print now:
 * a request prints when its document is loaded, a reload of the same document during the request never prints again,
 * and the end of the request (`wanted` false) arms the next one, for the same document too.
 */
export class PrintOnce {
  private printedFor: string | null = null;

  next(wanted: boolean, id: string | null): boolean {
    if (!wanted) {
      this.printedFor = null;
      return false;
    }
    if (id === null || this.printedFor === id) return false;
    this.printedFor = id;
    return true;
  }

  /** Another document opened in the window: its own request starts afresh. */
  reset(): void {
    this.printedFor = null;
  }
}
