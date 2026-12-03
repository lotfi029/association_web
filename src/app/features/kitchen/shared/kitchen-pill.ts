import { docStatusPill, type DocStatusInfo } from '@ui/status-flow/status-flow';
import { enumLabel, type EnumKind } from '@util/enum-labels';

/** KW0: a Kitchen V2 status pill - the variant from the shared `STATUS_MAP`, the word from the kitchen's own label group
 * (`kitchenLineStatus`, `kitchenRequestStatus`, … - twins of API `KitchenLabels.cs`). */
export function kitchenPill(kind: EnumKind, status: string | null | undefined): DocStatusInfo {
  const variant = status ? docStatusPill(status).variant : 'archived';
  return { variant, label: enumLabel(kind, status) };
}
