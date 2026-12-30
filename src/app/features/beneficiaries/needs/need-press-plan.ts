import type { NeedDto, NeedPressDocument, NeedPressKind, NeedPressPlan, NeedPressRefusal } from '@data/beneficiaries/models/need.model';
import { InventoryPermissions } from '@core/permissions/permissions';
import { type Has, executeKind, mayPress } from './need-actions';
import type { NeedPressMode } from './need-press';

/** The refusals another account can cure, so the window offers the account picker beside them. */
const ACCOUNT_CODES: readonly string[] = ['Need.Incomplete', 'Finance.AccountNotFound', 'Finance.AccountInactive', 'Finance.FundInactive', 'Finance.InsufficientBalance'];

export interface PressGroups {
  readonly groups: ReadonlyMap<NeedPressKind, readonly string[]>;
  /** Needs no route is asked about, with the reason. */
  readonly skipped: Readonly<Record<string, string>>;
}

/** The needs per route. One the caller can't press, or a money need under «شراء», is left out with its reason. */
export function pressGroups(mode: NeedPressMode, needs: readonly NeedDto[], has: Has): PressGroups {
  const groups = new Map<NeedPressKind, string[]>();
  const skipped: Record<string, string> = {};
  for (const n of needs) {
    if (mode === 'buy' && n.kind === 'Finance') {
      skipped[n.id] = 'الاحتياج المالي لا يُشترى.';
      continue;
    }
    const kind = mode === 'buy' ? 'buy' : executeKind(n);
    if (!mayPress(kind, has)) {
      skipped[n.id] = n.kind === 'Finance' ? 'ينفّذه من يملك صلاحية المصروفات.' : 'ينفّذه من يملك صلاحية المخزن.';
      continue;
    }
    groups.set(kind, [...(groups.get(kind) ?? []), n.id]);
  }
  return { groups, skipped };
}

/** What the picker beside a left-out need chooses, or null when no choice here can cure it. */
export function curedBy(n: NeedDto | undefined, refusal: Pick<NeedPressRefusal, 'code'>): 'account' | 'warehouse' | null {
  if (!n) return null;
  if (n.kind === 'Finance') {
    const only = n.missing.every((m) => m === 'الحساب');
    return only && ACCOUNT_CODES.includes(refusal.code) ? 'account' : null;
  }
  return (refusal.code === 'Need.Incomplete' && n.missing.every((m) => m === 'المخزن')) || refusal.code === 'Warehouse.NotFound' ? 'warehouse' : null;
}

/** The most needs one press takes (`MaxNeeds` in the API: a 400 above it). */
export const MAX_PRESS = 200;

/** The address of the confirmation's own page for these needs (`need-press-page`). */
export function executePageLink(needIds: readonly string[]): string {
  return `/beneficiaries/needs/execute?ids=${needIds.join(',')}`;
}

/** The need ids of that address: well-formed, each once, at most `MAX_PRESS`. */
export function executePageIds(value: string | null): readonly string[] {
  const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return [...new Set((value ?? '').split(',').filter((id) => guid.test(id)))].slice(0, MAX_PRESS);
}

export function planNeedIds(p: NeedPressPlan): readonly string[] {
  return p.needIds ?? [...new Set((p.lines ?? []).map((l) => l.needId))];
}

/** One planned document's key in the window (a need split over two warehouses has two documents). */
export function planKey(p: NeedPressPlan): string {
  return `${p.docType}|${p.warehouseId ?? p.accountId ?? ''}|${[...planNeedIds(p)].sort().join()}`;
}

/** The file chosen for a made document: matched by its type and needs, in the plan's order (the documents of a split need
 *  are numbered in that same order). Takes each file once. */
export function takeFile(doc: NeedPressDocument, plans: readonly NeedPressPlan[], files: Map<string, File>): File | null {
  const needs = [...doc.needIds].sort().join();
  for (const p of plans) {
    const key = planKey(p);
    const file = files.get(key);
    if (file && p.docType === doc.docType && [...planNeedIds(p)].sort().join() === needs) {
      files.delete(key);
      return file;
    }
  }
  return null;
}

/** What the file field of a planned document asks for. */
export function fileAsk(p: Pick<NeedPressPlan, 'requiredFile'>): string {
  return p.requiredFile === 'Pledge' ? 'ارفع الإقرار الموقّع لتسليم الإعارة الآن' : 'ارفع إثبات التسليم لإنهاء الصرف الآن';
}

/** The window may ask for the file only of someone who can upload it and finish the document right after. */
export function mayAttach(p: NeedPressPlan, has: Has): boolean {
  if (p.requiredFile === 'Pledge') return has(InventoryPermissions.Lending.Manage);
  return p.requiredFile === 'DistributionProof' && has(InventoryPermissions.StockEntries.View) && has(InventoryPermissions.StockEntries.Create) && has(InventoryPermissions.StockEntries.Submit);
}
