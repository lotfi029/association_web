import type { ProgramSummary } from '@data/finance/models/program.model';
import type { PillVariant } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';

const PROGRAM_TONES: Readonly<Record<string, PillVariant>> = { Draft: 'neutral', Planned: 'info', Active: 'success', Closed: 'archived' };
const COMMITMENT_TONES: Readonly<Record<string, PillVariant>> = { Active: 'success', Paused: 'warning', Ended: 'archived' };
const ENROLLMENT_TONES: Readonly<Record<string, PillVariant>> = { Waiting: 'info', Active: 'success', Paused: 'warning', Exited: 'archived' };

export interface PillText {
  readonly variant: PillVariant;
  readonly label: string;
}

/** SE-1: the program status pill. */
export function programPill(status: string): PillText {
  return { variant: PROGRAM_TONES[status] ?? 'neutral', label: enumLabel('programStatus', status) };
}

/** SE-1: a commitment's status pill. */
export function commitmentPill(status: string): PillText {
  return { variant: COMMITMENT_TONES[status] ?? 'neutral', label: enumLabel('commitmentStatus', status) };
}

/** SE-1: an enrollment's status pill. */
export function enrollmentPill(status: string): PillText {
  return { variant: ENROLLMENT_TONES[status] ?? 'neutral', label: enumLabel('enrollmentStatus', status) };
}

/** The kind cell: «نقدي» / «عيني» / «نقدي وعيني». */
export function programKindText(row: Pick<ProgramSummary, 'supportsCash' | 'supportsGoods'>): string {
  if (row.supportsCash && row.supportsGoods) return 'نقدي وعيني';
  return row.supportsGoods ? 'عيني' : 'نقدي';
}
