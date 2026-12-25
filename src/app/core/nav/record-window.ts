import { InjectionToken, inject } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import type { Permission } from '@core/permissions/permissions';
import { tabAnyOf } from './ia';
import { recordPageAnyOf } from './record-pages';

/** A record that has a side window of its own; a stock document also names its type's tab on «المستندات». */
export type RecordRef =
  | { readonly kind: 'document'; readonly id: string; readonly tab: string }
  | {
      readonly kind:
        | 'transaction'
        | 'account'
        | 'fund'
        | 'partyAccount'
        | 'supplier'
        | 'warehouse'
        | 'kitchenLine'
        | 'kitchenPurchaseOrder'
        | 'mealBatch'
        /** These two open their page: neither has a window that works outside its list. */
        | 'meal'
        | 'item';
      readonly id: string;
    };

/**
 * Opens a record in its own side window over the current page (a report's row). The windows live in their features, which
 * another feature may not import (boundaries), so the app root provides it (`app.config.ts`).
 */
export interface RecordWindow {
  /** `changed` runs after an action in the window. */
  open(ref: RecordRef, changed: () => void): void;
}

export const RECORD_WINDOW = new InjectionToken<RecordWindow>('RECORD_WINDOW');

/** The permissions that open the record from its own list. */
export function recordAnyOf(ref: RecordRef): readonly Permission[] {
  switch (ref.kind) {
    case 'document':
      return tabAnyOf('docs', ref.tab);
    case 'partyAccount':
      return tabAnyOf('ftx', 'parties');
    case 'kitchenLine':
      return tabAnyOf('kprod', 'lines');
    // Who the API's read of the order lets in: the kitchen's own tab also opens with `Kitchen.Store.View`, which that read refuses.
    case 'kitchenPurchaseOrder':
      return ['Inventory.PurchaseOrders.View', 'Kitchen.Purchases.Receive', 'Kitchen.Purchases.Manage', 'Kitchen.MaterialRequests.Submit'];
    case 'mealBatch':
      return tabAnyOf('kmeals', 'batches');
    case 'meal':
      return tabAnyOf('kprod', 'meals');
    case 'item':
      return tabAnyOf('items', 'items');
    default:
      return recordPageAnyOf(ref.kind);
  }
}

/** What a report's row does with the record it names: a function that opens it, or undefined (plain text) when the row
 * names none or the caller could not open it from its own list. */
export function injectRecordOpener(): (ref: RecordRef | null | undefined, changed: () => void) => (() => void) | undefined {
  const window = inject(RECORD_WINDOW);
  const permissions = inject(PermissionService);
  return (ref, changed) => (ref && recordAnyOf(ref).some((p) => permissions.has(p)) ? () => window.open(ref, changed) : undefined);
}
