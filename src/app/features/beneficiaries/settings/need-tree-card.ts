import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import type { SocialStatusSummary } from '@data/beneficiaries/models/beneficiary.model';
import { NEED_TARGET_LABELS, type NeedCategoryNode, type NeedCategoryRequest, type NeedTarget } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCheckList, type CheckListOption } from '@ui/check-list/check-list';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { checkedOf } from '@util/dom';
import { isMoney } from '@util/money';
import { ToastBus } from '@util/toast-bus';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { sectionById } from './settings-sections';

const MAX_LEVEL = 3;

interface Row {
  readonly node: NeedCategoryNode;
  readonly root: NeedCategoryNode;
  readonly hasChildren: boolean;
}

interface Draft {
  nameAr: string;
  target: NeedTarget | '';
  isSensitive: boolean;
  minAge: number | null;
  socialStatusIds: readonly string[];
  isSelectable: boolean;
  defaultUnit: string;
  defaultUnitCost: number | null;
  sortOrder: number | null;
  isSponsorable: boolean;
}

const EMPTY: Draft = {
  nameAr: '', target: '', isSensitive: false, minAge: null, socialStatusIds: [], isSelectable: true, defaultUnit: '',
  defaultUnitCost: null, sortOrder: null, isSponsorable: false,
};

/** The form is open for: a new root, a new child under `parent`, or the existing `node`. */
type Editing = { readonly mode: 'root' } | { readonly mode: 'child'; readonly parent: NeedCategoryNode } | { readonly mode: 'edit'; readonly node: NeedCategoryNode };

/**
 * FC W2 (ERD v4 H1-H6): the needs tree in the families' settings — up to three levels. The rules (for whom, sensitive,
 * minimum age, social statuses) live on the root only; a child shows «يرث قواعد الجذر» and the root's rules. Add a root
 * or a child, rename / edit, activate / deactivate — never a delete, never a move. A sensitive branch is shown and
 * edited only with `Members.Health` (the server drops it otherwise).
 */
@Component({
  selector: 'app-need-tree-card',
  imports: [AmsButton, AmsCellTemplateDirective, AmsCheckList, AmsQuickCreate, AmsField, AmsListFrame, AmsOpener, AmsPageFrame, AmsPill, AmsTable],
  template: `
    <ams-page-frame data-testid="need-tree-card">
    <ams-list-frame
      heading="شجرة الاحتياجات"
      testId="need-tree"
      [loading]="tree.isLoading()"
      [failed]="!tree.hasValue() && !tree.isLoading()"
      [rowCount]="rows().length"
      errorMessage="تعذّر تحميل شجرة الاحتياجات."
      emptyTitle="لا توجد بنود بعد."
      (retried)="tree.reload()"
    >
      <span listSummary><strong class="tree-title">شجرة الاحتياجات</strong> <span data-testid="need-tree-count">{{ countText() }}</span></span>
      @if (canUpdate()) {
        <ams-button listCreate variant="primary" (click)="openRoot()" data-testid="need-add-root">{{ createLabel }}</ams-button>
      }
      <p class="card-note" listChosen>ثلاثة مستويات على الأكثر. قواعد الاستحقاق (لمن، صحي، الحد الأدنى للعمر، الحالات الاجتماعية) على الجذر فقط ويرثها ما تحته. لا يُحذف بند؛ يُلغى تفعيله.</p>
      <ams-table label="شجرة الاحتياجات" [asList]="true" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="columns()" [rows]="rows()" [rowId]="rowId" [cellText]="cellText">
        <ng-template amsCellTemplate="name" let-r>
          <div class="tree-node" [class.tree-node--2]="r.node.level === 2" [class.tree-node--3]="r.node.level === 3" [attr.data-testid]="'need-node-' + r.node.id">
            <div class="tree-name">
              <b class="one" [title]="r.node.nameAr">{{ r.node.nameAr }}</b>
              @if (r.hasChildren) {
                <ams-opener [expanded]="isOpen(r.node.id)" (click)="toggleOpen(r.node.id)" [testId]="'need-expand-' + r.node.id">{{ isOpen(r.node.id) ? 'طيّ' : 'توسيع' }}</ams-opener>
              }
              @if (r.node.isSensitive) {
                <ams-pill variant="danger">صحي</ams-pill>
              }
              @if (r.node.level === 1 && r.node.isSponsorable) {
                <ams-pill variant="accent" [attr.data-testid]="'need-sponsorable-' + r.node.id">قابل للكفالة</ams-pill>
              }
            </div>
            <span class="ams-row__sub one" [title]="rulesText(r)">@if (!r.node.isSelectable) {عنوان فقط · }{{ rulesText(r) }}</span>
          </div>
        </ng-template>
        <ng-template amsCellTemplate="status" let-r>
          <ams-pill [variant]="r.node.isActive ? 'success' : 'archived'">{{ r.node.isActive ? 'نشط' : 'غير نشط' }}</ams-pill>
        </ng-template>
        <ng-template amsCellTemplate="actions" let-r>
          <ams-button variant="ghost" size="sm" (click)="openEdit(r.node)">تعديل</ams-button>
          <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="toggleActive(r.node)">{{ r.node.isActive ? 'إلغاء التفعيل' : 'تفعيل' }}</ams-button>
          @if (r.node.level < maxLevel) {
            <ams-button variant="ghost" size="sm" (click)="openChild(r.node)" [attr.data-testid]="'need-add-child-' + r.node.id">فرع جديد</ams-button>
          }
        </ng-template>
      </ams-table>
    </ams-list-frame>
    </ams-page-frame>

    <!-- RD2 (A6 / M1): the node form opens in the side window (fields unchanged). -->
    @if (editing(); as e) {
      <ams-quick-create [open]="true" (openChange)="$event || editing.set(null)" [startDetailed]="e.mode === 'edit'" [title]="formTitle(e)" [busy]="busy()" [dirty]="dirty()" testId="need-tree-form" saveLabel="حفظ" (saved)="save(e)">
          <div class="priority-fields">
            <ams-field label="الاسم بالعربية" [value]="draft().nameAr" (valueChange)="patch('nameAr', $event ?? '')" data-testid="need-tree-name" />
            @if (isRootForm(e)) {
              <ams-field label="لمن" kind="select" [options]="targetOptions" [value]="draft().target" (valueChange)="patch('target', $event ?? '')" data-testid="need-tree-target" />
            }
          </div>
          @if (error(); as msg) {
            <p class="inline-error" role="alert" data-testid="need-tree-error">{{ msg }}</p>
          }
          <div qcDetails>
            <div class="priority-fields">
              @if (isRootForm(e)) {
                <ams-field label="الحد الأدنى للعمر" kind="number" [step]="1" [minValue]="0" [maxValue]="120" [value]="draft().minAge" (valueChange)="patch('minAge', $event)" />
              }
              <ams-field label="الوحدة الافتراضية" [optional]="true" [value]="draft().defaultUnit" (valueChange)="patch('defaultUnit', $event ?? '')" />
              <ams-field label="تكلفة الوحدة الافتراضية (جنيه)" kind="number" [step]="0.01" [minValue]="0" [value]="draft().defaultUnitCost" (valueChange)="patch('defaultUnitCost', $event)" />
              <ams-field label="الترتيب" kind="number" [step]="1" [minValue]="0" [value]="draft().sortOrder" (valueChange)="patch('sortOrder', $event)" />
            </div>
            <label class="checkbox-row">
              <input type="checkbox" [checked]="draft().isSelectable" (change)="patch('isSelectable', checkedOf($event))" />
              يُختار في بند احتياج (لا لعنوان مجموعة)
            </label>
            @if (isRootForm(e)) {
              @if (canHealth()) {
                <label class="checkbox-row">
                  <input type="checkbox" [checked]="draft().isSensitive" (change)="patch('isSensitive', checkedOf($event))" data-testid="need-tree-sensitive" />
                  احتياج صحي (لا يراه إلا صاحب صلاحية البيانات الصحية)
                </label>
              }
              <label class="checkbox-row">
                <input type="checkbox" [checked]="draft().isSponsorable" (change)="patch('isSponsorable', checkedOf($event))" data-testid="need-tree-sponsorable" />
                قابل للكفالة
              </label>
              <ams-check-list label="الحالات الاجتماعية المستحقة (فارغ = الكل)" [options]="statusOptions()" [value]="draft().socialStatusIds" (valueChange)="patch('socialStatusIds', $event)" />
            }
          </div>
      </ams-quick-create>
    }
  `,
  styleUrls: ['./need-tree-card.scss', '../family-shared.scss'],
})
export class NeedTreeCard {
  private readonly api = inject(NeedsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly maxLevel = MAX_LEVEL;
  protected readonly canUpdate = computed(() => this.permissions.has(BeneficiariesPermissions.Settings.Manage));
  protected readonly canHealth = computed(() => this.permissions.has(BeneficiariesPermissions.Members.Health));
  protected readonly targetOptions: readonly FieldOption[] = (Object.entries(NEED_TARGET_LABELS) as [NeedTarget, string][]).map(([value, label]) => ({ value, label }));

  protected readonly createLabel = sectionById('tree').create;
  protected readonly tree = safeRxResource({ stream: () => this.api.tree() });
  private readonly socialStatuses = safeHttpResource<readonly SocialStatusSummary[]>(() => '/api/social-statuses?includeInactive=true');
  protected readonly statusOptions = computed<readonly CheckListOption[]>(() =>
    (this.socialStatuses.value() ?? []).map((s) => ({ value: s.id, label: s.nameAr, disabled: !s.isActive })),
  );
  private readonly statusNames = computed(() => new Map((this.socialStatuses.value() ?? []).map((s) => [s.id, s.nameAr])));

  private readonly open = signal<ReadonlySet<string>>(new Set());
  protected readonly editing = signal<Editing | null>(null);
  protected readonly draft = signal<Draft>(EMPTY);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  /** «—» until the tree is read: a count that is not known is never 0. */
  protected readonly countText = computed(() => {
    const walk = (nodes: readonly NeedCategoryNode[]): number => nodes.reduce((n, c) => n + 1 + walk(c.children), 0);
    const tree = this.tree.value();
    return tree ? String(walk(tree)) : '—';
  });

  /** The visible rows: roots, and the children of every open node. */
  protected readonly rows = computed<readonly Row[]>(() => {
    const out: Row[] = [];
    const open = this.open();
    const walk = (nodes: readonly NeedCategoryNode[], root: NeedCategoryNode | null): void => {
      for (const n of [...nodes].sort((a, b) => a.sortOrder - b.sortOrder || a.nameAr.localeCompare(b.nameAr, 'ar'))) {
        const r = root ?? n;
        out.push({ node: n, root: r, hasChildren: n.children.length > 0 });
        if (open.has(n.id)) walk(n.children, r);
      }
    };
    walk(this.tree.value() ?? [], null);
    return out;
  });

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'name', label: 'البند', stackRole: 'main' },
    { key: 'status', label: 'الحالة', stackRole: 'end' },
    ...(this.canUpdate() ? [{ key: 'actions', label: 'إجراءات', stackRole: 'action' } as TableColumn] : []),
  ]);
  protected readonly rowId = (r: Row): string => r.node.id;
  protected readonly cellText = (r: Row): string => r.node.nameAr;

  protected isOpen(id: string): boolean {
    return this.open().has(id);
  }

  protected toggleOpen(id: string): void {
    const next = new Set(this.open());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.open.set(next);
  }

  protected rulesText(r: Row): string {
    const root = r.root;
    const parts = [`لمن: ${root.targetAr ?? '—'}`];
    if (root.minAge !== null) parts.push(`من سن ${root.minAge}`);
    if (root.socialStatusIds.length) parts.push(root.socialStatusIds.map((id) => this.statusNames().get(id) ?? '—').join('، '));
    return r.node.level === 1 ? parts.join(' · ') : `يرث قواعد الجذر (${parts.join(' · ')})`;
  }

  protected isRootForm(e: Editing): boolean {
    return e.mode === 'root' || (e.mode === 'edit' && e.node.parentId === null);
  }

  protected formTitle(e: Editing): string {
    return e.mode === 'root' ? this.createLabel : e.mode === 'child' ? `فرع جديد تحت «${e.parent.nameAr}»` : `تعديل «${e.node.nameAr}»`;
  }

  protected patch<K extends keyof Draft>(key: K, value: Draft[K]): void {
    this.dirty.set(true);
    this.draft.set({ ...this.draft(), [key]: value });
  }

  protected readonly checkedOf = checkedOf;

  /** RD2: unsaved edits in the node window («تجاهل التغييرات؟» on close). */
  protected readonly dirty = signal(false);

  protected openRoot(): void {
    this.dirty.set(false);
    this.start({ mode: 'root' }, { ...EMPTY, target: 'Family' });
  }

  protected openChild(parent: NeedCategoryNode): void {
    this.dirty.set(false);
    this.start({ mode: 'child', parent }, EMPTY);
  }

  protected openEdit(n: NeedCategoryNode): void {
    this.dirty.set(false);
    this.start({ mode: 'edit', node: n }, {
      nameAr: n.nameAr, target: n.target ?? '', isSensitive: n.isSensitive, minAge: n.minAge, socialStatusIds: n.socialStatusIds,
      isSelectable: n.isSelectable, defaultUnit: n.defaultUnit ?? '', defaultUnitCost: n.defaultUnitCost, sortOrder: n.sortOrder,
      isSponsorable: n.isSponsorable ?? false,
    });
  }

  private start(e: Editing, d: Draft): void {
    this.draft.set(d);
    this.error.set(null);
    this.editing.set(e);
  }

  protected async save(e: Editing): Promise<void> {
    const d = this.draft();
    const root = this.isRootForm(e);
    if (!d.nameAr.trim()) {
      this.error.set('الاسم بالعربية مطلوب.');
      return;
    }
    if (root && !d.target) {
      this.error.set('اختر لمن يكون الاحتياج.');
      return;
    }
    if (d.defaultUnitCost !== null && !isMoney(d.defaultUnitCost)) {
      this.error.set('تكلفة الوحدة رقم غير سالب بخانتين عشريتين على الأكثر.');
      return;
    }
    if (d.minAge !== null && (!Number.isInteger(d.minAge) || d.minAge < 0 || d.minAge > 120)) {
      this.error.set('الحد الأدنى للعمر رقم صحيح من 0 إلى 120.');
      return;
    }

    const request: NeedCategoryRequest = {
      parentId: e.mode === 'child' ? e.parent.id : e.mode === 'edit' ? e.node.parentId : null,
      nameAr: d.nameAr.trim(),
      target: root ? (d.target as NeedTarget) : null,
      isSensitive: root && d.isSensitive,
      minAge: root ? d.minAge : null,
      socialStatusIds: root ? d.socialStatusIds : null,
      isSelectable: d.isSelectable,
      defaultUnit: d.defaultUnit.trim() || null,
      defaultUnitCost: d.defaultUnitCost,
      sortOrder: d.sortOrder,
      isSponsorable: root && d.isSponsorable,
    };
    await this.run(async () => {
      if (e.mode === 'edit') await firstValueFrom(this.api.updateCategory(e.node.id, request));
      else await firstValueFrom(this.api.createCategory(request));
      if (e.mode === 'child') this.open.set(new Set([...this.open(), e.parent.id]));
      this.editing.set(null);
      this.toast.show('تم الحفظ.', 'success');
    });
  }

  protected async toggleActive(n: NeedCategoryNode): Promise<void> {
    await this.run(() => firstValueFrom(this.api.setCategoryActive(n.id, !n.isActive)));
  }

  private async run(action: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.tree.reload();
    } catch (error: unknown) {
      const msg = error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
      if (this.editing()) this.error.set(msg);
      else this.toast.show(msg, 'danger');
    } finally {
      this.busy.set(false);
    }
  }
}
