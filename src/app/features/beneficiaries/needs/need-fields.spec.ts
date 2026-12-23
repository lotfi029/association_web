import type { NeedDto } from '@data/beneficiaries/models/need.model';
import { copyDraftOf, draftOf } from './need-fields';

describe('copyDraftOf', () => {
  const need = (neededBy: string | null): NeedDto =>
    ({ kind: 'Finance', categoryId: 'c', amount: 40, accountId: 'a', priority: 'Urgent', neededBy }) as NeedDto;

  it('keeps everything of the need, a coming date included', () => {
    expect(copyDraftOf(need('2026-12-23'), '2026-12-23')).toEqual(draftOf(need('2026-12-23')));
    expect(copyDraftOf(need(null), '2026-12-23')).toEqual(draftOf(need(null)));
  });

  it('leaves out only a needed-by date already past', () => {
    expect(copyDraftOf(need('2026-12-22'), '2026-12-23')).toEqual({ ...draftOf(need('2026-12-22')), neededBy: '' });
  });
});
