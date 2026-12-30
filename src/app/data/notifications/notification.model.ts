/** Mirrors `Notifications.Contracts/NotificationContracts.cs`. */
export interface NotificationRow {
  readonly id: string;
  readonly kind: number;
  readonly module: string;
  readonly titleAr: string;
  /** Names up to two records, or says how many remain once some are finished. */
  readonly lineAr: string;
  readonly sentAtUtc: string;
  readonly isUnread: boolean;
  /** «تم»: nothing waits in it any more. Never unread. */
  readonly isDone: boolean;
  /** How many records it was sent with, and how many of them still wait. */
  readonly total: number;
  readonly remaining: number;
}

export interface NotificationList {
  readonly items: readonly NotificationRow[];
  /** The modules the person has notifications from, whatever the filters are. */
  readonly modules: readonly string[];
}

export interface NotificationRecord {
  readonly recordId: string;
  readonly nameAr: string;
}

/** One notification with the records that still wait. */
export interface NotificationDetail {
  readonly id: string;
  readonly kind: number;
  readonly module: string;
  readonly titleAr: string;
  readonly total: number;
  readonly records: readonly NotificationRecord[];
}

/** What the notifications of one kind are about, and what the button of a record does. A kind this app does not know yet (an API
 * released before it) is listed and opens with the names alone. */
export interface NotificationKind {
  /** The page its records are on: the title of the window that lists them. */
  readonly pageLabel: string;
  readonly action: string;
  /** The caller may do it: the button is gated like the calls behind it. */
  readonly allowed: () => boolean;
  /** Opens the window of the action for one record. `changed` runs after what is done there. */
  readonly open: (recordId: string, changed: () => void) => void;
}
export type NotificationKinds = Readonly<Record<number, NotificationKind>>;
