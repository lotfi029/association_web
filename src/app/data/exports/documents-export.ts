import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, signal, type Signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { withParsedBlobError } from '@core/http/blob-error';
import { downloadPosted, printPosted } from '@core/http/download';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions, InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { ToastBus } from '@util/toast-bus';

/** Each list that exports: its address, and the permission of its sheet. */
const LISTS = {
  documents: { path: '/api/inventory/documents', sheet: InventoryPermissions.Reports.Export },
  'purchase-orders': { path: '/api/inventory/purchase-orders', sheet: InventoryPermissions.Reports.Export },
  lendings: { path: '/api/inventory/lendings', sheet: InventoryPermissions.Reports.Export },
  transactions: { path: '/api/finance/transactions', sheet: FinancePermissions.Reports.Export },
  loans: { path: '/api/finance/loans', sheet: FinancePermissions.Reports.Export },
  reconciliations: { path: '/api/finance/reconciliations', sheet: FinancePermissions.Reports.Export },
  families: { path: '/api/families', sheet: BeneficiariesPermissions.Beneficiaries.Export },
  needs: { path: '/api/needs', sheet: BeneficiariesPermissions.Beneficiaries.Export },
  'spn-sponsorships': { path: '/api/spn/sponsorships', sheet: BeneficiariesPermissions.Sponsorships.Export },
  'spn-orders': { path: '/api/spn/orders', sheet: BeneficiariesPermissions.Sponsorships.Export },
  'spn-payments': { path: '/api/spn/payments', sheet: BeneficiariesPermissions.Sponsorships.Export },
  'spn-needs': { path: '/api/spn/needs', sheet: BeneficiariesPermissions.Sponsorships.Export },
  'production-lines': { path: '/api/kitchen/production-lines', sheet: KitchenPermissions.Reports.Export },
  'material-requests': { path: '/api/kitchen/material-requests', sheet: KitchenPermissions.Reports.Export },
  'kitchen-transfers': { path: '/api/kitchen/transfers', sheet: KitchenPermissions.Reports.Export },
  'material-out': { path: '/api/kitchen/material-out', sheet: KitchenPermissions.Reports.Export },
  'meal-batches': { path: '/api/kitchen/meal-batches', sheet: KitchenPermissions.Reports.Export },
  'meal-distributions': { path: '/api/kitchen/meal-distributions', sheet: KitchenPermissions.Reports.Export },
  'meal-waste': { path: '/api/kitchen/meal-waste', sheet: KitchenPermissions.Reports.Export },
} as const;

export type ExportList = keyof typeof LISTS;

/** What «تصدير» offers and does, for `ams-menu-button` (its `items` and `selected`). */
export interface DocumentsExport {
  readonly items: Signal<readonly { readonly id: string; readonly label: string; readonly detail?: string; readonly path: null; readonly query: null }[]>;
  readonly busy: Signal<boolean>;
  /** One file of these documents, in this order. */
  readonly run: (ids: Iterable<string>, format: string) => Promise<void>;
  /** What `Paper.print` does with one document on an iPhone or an iPad: its PDF waits for the share sheet. Nothing is started while
   * another file is made. A window that shows its refusals itself gives `refused`; a file that is not `wanted` any more, or whose window is gone, is dropped. */
  readonly print: (id: string, on?: { readonly wanted?: () => boolean; readonly refused?: (why: string) => void }) => Promise<void>;
  /** The file for `print` is being made. */
  readonly printing: Signal<boolean>;
}

const item = (id: string, label: string, detail?: string) => ({ id, label, detail, path: null, query: null });

/** EXP-C: one file of the documents chosen in a list, or of the one that is open (`POST <its list>/export`). The PDF is for who
 * reads the list; the sheet asks for the module's export permission too, so it is not offered without it. `one`: a window has a single document, so nothing is said about many. */
export function injectDocumentsExport(list: ExportList, one = false): DocumentsExport {
  const http = inject(HttpClient);
  const errors = inject(ErrorDisplayService);
  const toast = inject(ToastBus);
  const permissions = inject(PermissionService);
  const window = inject(DestroyRef);
  const making = signal<'file' | 'print' | null>(null);
  const busy = computed(() => making() !== null);
  const make = async (use: 'file' | 'print', work: () => Promise<void>, otherwise: string, refused = (why: string): void => toast.show(why, 'danger')): Promise<void> => {
    if (busy()) return;
    making.set(use);
    toast.show('جارٍ إعداد الملف…', 'info');
    try {
      await work();
    } catch (error: unknown) {
      const readable = await withParsedBlobError(error);
      refused(readable instanceof HttpErrorResponse ? errors.refusalFor(readable) : otherwise);
    } finally {
      making.set(null);
    }
  };
  const url = `${LISTS[list].path}/export`;
  return {
    items: computed(() => [
      item('pdf', 'بي دي إف', one ? undefined : 'كل مستند في صفحة جديدة'),
      ...(permissions.has(LISTS[list].sheet) ? [item('xlsx', 'إكسل', one ? undefined : 'سطر لكل مستند')] : []),
    ]),
    busy,
    run: async (ids, format) => {
      const chosen = [...ids];
      if (!chosen.length) return;
      await make('file', () => downloadPosted(http, url, { ids: chosen, format }, `مستندات.${format}`), 'تعذّر التصدير.');
    },
    print: (id, { wanted = () => true, refused } = {}) =>
      make('print', () => printPosted(http, url, { ids: [id], format: 'pdf' }, 'مستند.pdf', () => wanted() && !window.destroyed), 'تعذّرت الطباعة.', refused),
    printing: computed(() => making() === 'print'),
  };
}
