import { InjectionToken } from '@angular/core';

/**
 * KD-N: opens one purchase order in its own window over the current page, so a production request can take its PO's next
 * step (kitchen approval, finance approval, receipt) without leaving the request. The PO window lives in the kitchen-store
 * feature, which the kitchen feature may not import (boundaries), so the app root provides it (`app.config.ts`).
 */
export interface PurchaseOrderWindow {
  /** Opens the PO; `changed` runs after any action in it, `closed` when it closes. */
  open(poId: string, handlers?: { readonly changed?: () => void; readonly closed?: () => void }): void;
}

export const PURCHASE_ORDER_WINDOW = new InjectionToken<PurchaseOrderWindow>('PURCHASE_ORDER_WINDOW');
