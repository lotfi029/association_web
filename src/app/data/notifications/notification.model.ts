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
  /** «تم»: nothing waits in it any more. Never unread. One that only informs never is. */
  readonly isDone: boolean;
  /** «متأخر»: the day of what it was sent with has passed, and something in it still waits. */
  readonly isLate: boolean;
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

/** One notification with the records that still wait, or, when it only informs, all of them. */
export interface NotificationDetail {
  readonly id: string;
  readonly kind: number;
  readonly module: string;
  readonly titleAr: string;
  readonly total: number;
  readonly records: readonly NotificationRecord[];
}

/** Mirrors `Notifications.Contracts/NotificationSettingsContracts.cs`: a kind the caller can receive, and whether they left it on. */
export interface MyNotificationKind {
  readonly kind: number;
  readonly module: string;
  readonly isOn: boolean;
  /** The number it follows for everyone: days, or hours for a kind that counts them; null when it follows none. */
  readonly number: number | null;
}

/** A number of days the center keeps, for everyone. */
export interface NotificationKindDays {
  readonly kind: number;
  readonly days: number;
}

/** What opens for a record. */
export interface NotificationOpening {
  /** The caller may do it, or read it: it is gated like the calls behind it. */
  readonly allowed: () => boolean;
  /** Opens the window or the page for one record. `changed` runs after what is done there. */
  readonly open: (recordId: string, changed: () => void) => void;
}

/** A button of a record. */
export interface NotificationAction extends NotificationOpening {
  readonly label: string;
}

/** What the notifications of one kind are about, and what can be done with a record. A kind this app does not know yet (an API
 * released before it) is listed and opens with the names alone. */
export interface NotificationKind {
  /** The page its records are on: the title of the window that lists them. */
  readonly pageLabel: string;
  /** The first is the main one: the button of the row, and what opens for a notification of one record. A record shows them all. */
  readonly actions: readonly NotificationAction[];
  /** A kind that only informs has this and no `actions`: its record opens from its row, or by its name where several are listed, and no
   * button is shown. */
  readonly informs?: NotificationOpening;
}

/** The actions of a kind that this person may do. */
export const allowedActions = (kind: NotificationKind | null | undefined): readonly NotificationAction[] => kind?.actions.filter((a) => a.allowed()) ?? [];
/** What the name of a record opens in a kind that only informs, for this person; null in the other kinds. */
export const allowedInforms = (kind: NotificationKind | null | undefined): NotificationOpening | null => (kind?.informs?.allowed() ? kind.informs : null);
export type NotificationKinds = Readonly<Record<number, NotificationKind>>;
