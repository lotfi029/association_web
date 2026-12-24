import { InjectionToken } from '@angular/core';

/** How the window opens, and what the page behind it is told. */
export interface PurchaseOrderWindowOptions {
  /** The module the order is managed from; the kitchen when none is named. */
  readonly side?: 'kitchen' | 'inventory';
  /** The kitchen side only: the stores whose orders the caller may manage there. Without them the order is read only. */
  readonly stores?: readonly { readonly id: string; readonly nameAr: string }[];
  /** Runs after any action in the window. */
  readonly changed?: () => void;
  /** Runs when its own controls close it, not when the page is left. */
  readonly closed?: () => void;
}

/**
 * KD-N: opens one purchase order in its own window over the current page (a production request takes its PO's next step,
 * the low-stock report shows the order it made). The PO window lives in the kitchen-store feature, which other features
 * may not import (boundaries), so the app root provides it (`app.config.ts`).
 */
export interface PurchaseOrderWindow {
  open(poId: string, options?: PurchaseOrderWindowOptions): void;
}

export const PURCHASE_ORDER_WINDOW = new InjectionToken<PurchaseOrderWindow>('PURCHASE_ORDER_WINDOW');
