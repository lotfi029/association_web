/**
 * FRD saved views: where a user's own views of one list live in the browser - `ams.views.<employeeId>.<page>.<tab>`,
 * so two people on one browser never share views. Null without a signed-in user (nothing is saved then).
 */
export function viewsKey(employeeId: string | null | undefined, page: string, tab: string): string | null {
  return employeeId ? `ams.views.${employeeId}.${page}.${tab}` : null;
}
