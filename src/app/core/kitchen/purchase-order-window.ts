import { InjectionToken } from '@angular/core';

/** How the window opens, and what the page behind it is told. */
export interface PurchaseOrderWindowOptions {
  /** The module the order is managed from; the kitchen when none is named. */
  readonly side?: 'kitchen' | 'inventory';
  /** The kitchen side only: the stores whose orders the caller may manage there. Without them the order is read only. */
  readonly stores?: readonly { readonly id: string; readonly nameAr: string }[];
  /** What a new order still lacks, said in its window until something is done there. */
  readonly notice?: string | null;
  /** Runs after any action in the window. */
  readonly changed?: () => void;
  /** Runs when its own controls close it, not when the page is left. */
  readonly closed?: () => void;
}

/** An item under «حد الطلب» in one warehouse, as the low-stock report sends it; the quantities are in its stock unit. */
export interface PurchaseShortage {
  readonly itemId: string;
  readonly itemNameAr: string;
  /** The item it is a variant of; null for the others. */
  readonly templateId?: string | null;
  readonly warehouseId: string;
  readonly qty: number;
  readonly minQty: number;
  /** What confirmed orders still bring. */
  readonly onOrder: number;
}

export interface PurchaseOfShortagesOptions {
  /** Where the order may go, each with the side its orders are managed from. */
  readonly stores: readonly { readonly id: string; readonly nameAr: string; readonly side: 'kitchen' | 'inventory' }[];
  /** The warehouse to start with; else the first one with nothing on order. */
  readonly warehouseId?: string;
  /** Runs after the order is written, and after any action in its window. */
  readonly changed?: () => void;
}

/**
 * KD-N: opens one purchase order in its own window over the current page (a production request takes its PO's next step,
 * the low-stock report shows the order it made). The PO window lives in the kitchen-store feature, which other features
 * may not import (boundaries), so the app root provides it (`app.config.ts`).
 */
export interface PurchaseOrderWindow {
  open(poId: string, options?: PurchaseOrderWindowOptions): void;
  /** «شراء» (association_docs#242): a new order filled with what is short. Nothing is saved until the person confirms; the
   * order then opens in its own window. */
  buy(shortages: readonly PurchaseShortage[], options: PurchaseOfShortagesOptions): void;
}

export const PURCHASE_ORDER_WINDOW = new InjectionToken<PurchaseOrderWindow>('PURCHASE_ORDER_WINDOW');
