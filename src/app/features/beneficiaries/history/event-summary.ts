import {
  MEMBER_STATUS_LABELS,
  type MemberStatus,
} from '@data/beneficiaries/models/family-member.model';
import type { FamilyEvent } from '@data/beneficiaries/models/family-restructure.model';
import { formatDateOnly } from '@util/date';

/** One piece of a summary line: Arabic text, a number shown left-to-right, or the other family (a link when allowed). */
export type SummaryPart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | {
      readonly kind: 'family';
      readonly id: string;
      readonly number: string;
      readonly nameAr: string;
    };

export type SummaryLine = readonly SummaryPart[];

const OLD_HEAD_OUTCOME: Readonly<Record<string, string>> = {
  StaysMember: 'بقي فردًا في المستفيد',
  Deceased: 'متوفى',
  Left: 'ترك الأسرة',
  MovedOut: 'انتقل إلى مستفيد آخر',
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null;
/** The API writes some keys camelCase (`fromHead`, `otherFamily`) and the member lists' own PascalCase (`MemberNumber`). */
const str = (o: Obj | null, ...keys: string[]): string | null => {
  for (const k of keys) {
    const v = o?.[k];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
};
const text = (t: string): SummaryPart => ({ kind: 'text', text: t });
const code = (t: string): SummaryPart => ({ kind: 'code', text: t });

/** A member reference `{id, number, fullNameAr}` (or the PascalCase list item) → «name (BEN_FAM_…)». */
function person(o: Obj | null): SummaryPart[] {
  const name = str(o, 'fullNameAr', 'FullNameAr');
  const number = str(o, 'number', 'beneficiaryNumber', 'MemberNumber');
  if (!name && !number) return [text('—')];
  return number ? [text(`${name ?? '—'} (`), code(number), text(')')] : [text(name ?? '—')];
}

function family(o: Obj | null): SummaryPart | null {
  const id = str(o, 'id', 'Id');
  const number = str(o, 'number', 'Number');
  if (!id || !number) return null;
  return { kind: 'family', id, number, nameAr: str(o, 'fullNameAr', 'FullNameAr') ?? '' };
}

function membersLine(label: string, list: unknown): SummaryLine | null {
  if (!Array.isArray(list) || list.length === 0) return null;
  const parts: SummaryPart[] = [text(`${label}: `)];
  list.forEach((item, i) => {
    if (i > 0) parts.push(text('، '));
    parts.push(...person(obj(item)));
  });
  return parts;
}

const statusAr = (s: string | null): string =>
  s && s in MEMBER_STATUS_LABELS ? MEMBER_STATUS_LABELS[s as MemberStatus] : '—';

/**
 * FAM-W2 «سجل الأسرة»: a short Arabic summary of one event, built ONLY from the payload keys the API writes
 * (`Restructure.cs` / `FamilyMembers.cs` at 48d1c31). An unknown key is ignored and nothing is ever rendered raw; an
 * event with no known key gives no line (its `kindAr`, reason and actor still show).
 */
export function eventSummary(event: Pick<FamilyEvent, 'kind' | 'payload'>): readonly SummaryLine[] {
  const p = obj(event.payload);
  if (!p) return [];
  const lines: SummaryLine[] = [];
  switch (event.kind) {
    case 'HeadChanged': {
      if (obj(p['fromHead']) || obj(p['toHead'])) {
        lines.push([
          text('العائل: من '),
          ...person(obj(p['fromHead'])),
          text(' إلى '),
          ...person(obj(p['toHead'])),
        ]);
      }
      const outcome = str(p, 'oldHeadStatus');
      if (outcome && OLD_HEAD_OUTCOME[outcome])
        lines.push([text(`العائل السابق: ${OLD_HEAD_OUTCOME[outcome]}`)]);
      const before = str(p, 'familyNameBefore');
      const after = str(p, 'familyNameAfter');
      if (before && after && before !== after)
        lines.push([text(`اسم المستفيد: من «${before}» إلى «${after}»`)]);
      break;
    }
    case 'MembersMovedOut':
    case 'MembersMovedIn':
    case 'Split':
    case 'MergedInto':
    case 'MergedFrom': {
      const moved = membersLine(
        event.kind === 'MembersMovedIn' || event.kind === 'MergedFrom'
          ? 'الأفراد المنضمون'
          : 'الأفراد المنقولون',
        p['members'],
      );
      if (moved) lines.push(moved);
      const other = family(obj(p['otherFamily']));
      if (other) {
        const label =
          event.kind === 'MembersMovedIn' || event.kind === 'MergedFrom'
            ? 'من مستفيد '
            : event.kind === 'Split'
              ? 'إلى المستفيد الجديد '
              : 'إلى مستفيد ';
        lines.push([text(label), other]);
      }
      if (p['sourceHeadChanged'] === true && obj(p['sourceNewHead']))
        lines.push([text('العائل الجديد للمستفيد الأصلي: '), ...person(obj(p['sourceNewHead']))]);
      break;
    }
    case 'MemberStatusChanged': {
      const who = person(p);
      const date = str(p, 'date');
      lines.push([
        ...who,
        text(
          `: من ${statusAr(str(p, 'from'))} إلى ${statusAr(str(p, 'to'))}${date ? ` بتاريخ ${formatDateOnly(date)}` : ''}`,
        ),
      ]);
      break;
    }
  }
  return lines;
}
