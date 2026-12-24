import { describe, expect, it } from 'vitest';
import type { EntryItem } from '@data/finance/models/entry.model';
import type { DocumentSummary } from '@data/inventory/models/document.model';
import type { ProductionLineSummary } from '@data/kitchen/models/kv2.model';
import { documentDraft, entryDraft, lineDraft, newestFirst } from './draft';

const TODAY = '2026-12-24';
const doc = (id: string, createdAtUtc: string) => documentDraft({ id, number: id, createdAtUtc } as DocumentSummary);
const line = (id: string, plannedDate: string) => lineDraft({ id, number: id, plannedDate } as ProductionLineSummary);
const entry = (id: string, date: string) => entryDraft({ id, number: id, date } as EntryItem);

describe('newestFirst', () => {
  it("orders a date still to come as today's, after what was created today", () => {
    const nextWeek = line('next-week', '2026-12-31');
    const drafts = [
      nextWeek,
      entry('tomorrow', '2026-12-25'),
      doc('yesterday', '2026-12-23T09:00:00Z'),
      doc('morning', '2026-12-24T06:00:00Z'),
      doc('noon', '2026-12-24T10:00:00Z'),
      entry('last-week', '2026-12-17'),
    ];
    const ids = drafts.sort(newestFirst(TODAY)).map((d) => d.id);
    expect(ids.slice(0, 2)).toEqual(['noon', 'morning']);
    expect([...ids.slice(2, 4)].sort()).toEqual(['next-week', 'tomorrow']);
    expect(ids.slice(4)).toEqual(['yesterday', 'last-week']);
    // The row still shows its own date.
    expect(nextWeek.day).toBe('2026-12-31');
  });
});
