import { InjectionToken } from '@angular/core';

/** A sponsorship program, by its own id or by its pocket's. */
export type ProgramRef = { readonly sponsorshipId: string } | { readonly fundId: string };

/**
 * «إغلاق البرنامج», from the program in «الكفالات» and from its pocket in «الصناديق» (association_docs#158). The window lives in the
 * sponsors feature, which finance may not import (boundaries), so the app root provides it (`app.config.ts`). Both offer it only with
 * `Beneficiaries.Sponsorships.Manage`.
 */
export interface CloseProgram {
  /** `closed` runs once the program is closed. */
  open(program: ProgramRef, closed: () => void): void;
}

export const CLOSE_PROGRAM = new InjectionToken<CloseProgram>('CLOSE_PROGRAM');
