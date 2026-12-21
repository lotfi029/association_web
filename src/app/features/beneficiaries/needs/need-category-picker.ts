import { Component, computed, input, model } from '@angular/core';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import type { NeedCategoryNode } from '@data/beneficiaries/models/need.model';
import { AmsField, type FieldOption } from '@ui/field/field';
import { rootRefusal, selectableUnder } from './need-rules';

/**
 * NWF (05 `need-create`, «التصنيف»): the one needs-tree picker. Every selectable, active item under the roots that may
 * take a need for the chosen holder (the family as a whole, or this person: the root's target, minimum age and social
 * status - the API's `NeedRootRules`), labelled by its path. The roots left out are named with the reason under it, so
 * an empty choice is never a mystery. `need-tree-card` stays the tree's editor.
 */
@Component({
  selector: 'app-need-category-picker',
  imports: [AmsField],
  template: `
    <ams-field
      label="التصنيف"
      kind="select"
      [disabled]="disabled()"
      [options]="options()"
      [value]="value()"
      [error]="error()"
      (valueChange)="value.set($any($event) ?? '')"
      data-testid="need-category"
    />
    @if (excluded().length) {
      <p class="muted need-hint" data-testid="need-category-excluded">غير متاح لهذا الاختيار: {{ excludedText() }}</p>
    }
    @if (chosenRoot(); as r) {
      @if (r.isSensitive) {
        <p class="muted need-hint" data-testid="need-medical-hint">احتياج طبي: يظهر فقط لمن لديه صلاحية البيانات الصحية. التقرير الطبي يُرفع كمستند بعد الحفظ.</p>
      }
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--s1);
    }
    .need-hint {
      margin: 0;
      font-size: var(--fs-sm);
    }
  `,
})
export class NeedCategoryPicker {
  readonly tree = input<readonly NeedCategoryNode[]>([]);
  /** The holder: null = the family as a whole. */
  readonly person = input<FamilyMemberDto | null>(null);
  readonly disabled = input(false);
  readonly error = input<string | null>(null);
  readonly value = model<string>('');

  private readonly roots = computed(() => [...this.tree()].sort((a, b) => a.sortOrder - b.sortOrder));

  protected readonly options = computed<readonly FieldOption[]>(() => {
    const out: FieldOption[] = [];
    for (const root of this.roots()) {
      if (rootRefusal(root, this.person()) !== null) continue;
      for (const f of selectableUnder(root)) out.push({ value: f.node.id, label: f.path });
    }
    // An edit keeps a category the current rules would no longer offer, so the select never shows it blank.
    const current = this.value();
    if (current && !out.some((o) => o.value === current)) {
      const path = this.pathOf(current);
      if (path) out.unshift({ value: current, label: path });
    }
    return out;
  });

  protected readonly excluded = computed(() =>
    this.roots()
      .filter((r) => r.isActive)
      .map((r) => ({ root: r, reason: rootRefusal(r, this.person()) }))
      .filter((x): x is { root: NeedCategoryNode; reason: string } => x.reason !== null),
  );
  protected readonly excludedText = computed(() => this.excluded().map((x) => `${x.root.nameAr} (${x.reason})`).join('، '));

  protected readonly chosenRoot = computed(() => {
    const id = this.value();
    if (!id) return null;
    return this.roots().find((r) => this.contains(r, id)) ?? null;
  });

  private contains(n: NeedCategoryNode, id: string): boolean {
    return n.id === id || n.children.some((c) => this.contains(c, id));
  }

  private pathOf(id: string): string | null {
    const walk = (n: NeedCategoryNode, path: string): string | null => {
      if (n.id === id) return path;
      for (const c of n.children) {
        const found = walk(c, `${path} › ${c.nameAr}`);
        if (found) return found;
      }
      return null;
    };
    for (const r of this.roots()) {
      const found = walk(r, r.nameAr);
      if (found) return found;
    }
    return null;
  }
}
