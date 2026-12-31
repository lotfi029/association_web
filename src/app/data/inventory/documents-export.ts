import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, inject, signal, type Signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { withParsedBlobError } from '@core/http/blob-error';
import { downloadPosted } from '@core/http/download';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ToastBus } from '@util/toast-bus';

export type ExportList = 'documents' | 'purchase-orders' | 'lendings';

/** What «تصدير» offers and does, for `ams-menu-button` (its `items` and `selected`). */
export interface DocumentsExport {
  readonly items: Signal<readonly { readonly id: string; readonly label: string; readonly detail?: string; readonly path: null; readonly query: null }[]>;
  readonly busy: Signal<boolean>;
  /** One file of these documents, in this order. */
  readonly run: (ids: Iterable<string>, format: string) => Promise<void>;
}

const item = (id: string, label: string, detail?: string) => ({ id, label, detail, path: null, query: null });

/** EXP-C: one file of the documents chosen in a list, or of the one that is open (`POST /api/inventory/<list>/export`). The PDF is for who
 * reads the list; the sheet asks for `Inventory.Reports.Export` too, so it is not offered without it. `one`: a window has a single document, so nothing is said about many. */
export function injectDocumentsExport(list: ExportList, one = false): DocumentsExport {
  const http = inject(HttpClient);
  const errors = inject(ErrorDisplayService);
  const toast = inject(ToastBus);
  const permissions = inject(PermissionService);
  const busy = signal(false);
  return {
    items: computed(() => [
      item('pdf', 'بي دي إف', one ? undefined : 'كل مستند في صفحة جديدة'),
      ...(permissions.has(InventoryPermissions.Reports.Export) ? [item('xlsx', 'إكسل', one ? undefined : 'سطر لكل مستند')] : []),
    ]),
    busy,
    run: async (ids, format) => {
      const chosen = [...ids];
      if (busy() || !chosen.length) return;
      busy.set(true);
      toast.show('جارٍ إعداد الملف…', 'info');
      try {
        await downloadPosted(http, `/api/inventory/${list}/export`, { ids: chosen, format }, `مستندات.${format}`);
      } catch (error: unknown) {
        const readable = await withParsedBlobError(error);
        toast.show(readable instanceof HttpErrorResponse ? errors.refusalFor(readable) : 'تعذّر التصدير.', 'danger');
      } finally {
        busy.set(false);
      }
    },
  };
}
