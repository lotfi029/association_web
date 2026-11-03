import { httpResource } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import { AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPill, priorityVariant } from '@ui/pill/pill';
import { BeneficiaryDrawer } from '../drawer/beneficiary-drawer';
import { caseTypeNames } from '../family/case-type-names';
import { familyStatusLabel, familyStatusVariant } from '../family/family-status';

/**
 * FAM-W1 (plan §7): «ملف الأسرة» — «أسرة BEN_x», the family name, the head, the active pill and, for a merged family, the
 * banner «مدمجة في BEN_x» (a link when the caller may open it — V3). Below, every tab of the family drawer inline.
 * D5 (design v2, artboard Beneficiary; plan §1.2 `/families/:id`): the breadcrumb, initials, name,
 * status and household · case types (BS-A2: the row's own names) · social status · number · registration date, then every tab of today's
 * beneficiary drawer inline (`amsDrawerPage`): البيانات (edit, activate), ما صُرف له, and الكفالات (Finance's sponsorship card, only with `Finance.Sponsorships.View`, fund-scoped).
 * A beneficiary the API refuses reads «غير موجود أو خارج نطاقك».
 */
@Component({
  selector: 'app-beneficiary-profile-page',
  imports: [RouterLink, AmsDrawerPage, AmsIcon, AmsPill, BeneficiaryDrawer],
  templateUrl: './beneficiary-profile-page.html',
  styleUrls: ['../../employees/profile/employee-profile-page.scss', '../family-shared.scss'],
})
export class BeneficiaryProfilePage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly lookups = inject(BeneficiaryLookupsApiService);

  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
  protected readonly detail = httpResource<BeneficiarySummary>(() => {
    const id = this.id();
    return id ? `/api/families/${id}` : undefined;
  });
  /** The role-safe lookups the drawer itself reads (M9 F5/R7). */
  private readonly socialStatuses = rxResource({ stream: () => this.lookups.socialStatusLookups(true) });

  protected readonly priorityVariant = priorityVariant;
  protected readonly statusVariant = familyStatusVariant;
  protected readonly statusLabel = familyStatusLabel;
  protected readonly beneficiary = computed(() => (this.detail.hasValue() ? this.detail.value() : null));
  protected readonly initials = computed(() =>
    (this.beneficiary()?.nameAr ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w: string) => w.charAt(0))
      .join(' '),
  );
  protected readonly meta = computed(() => {
    const b = this.beneficiary();
    if (!b) return '';
    return [
      `الأفراد ${b.membersCount} من ${b.declaredHouseholdSize ?? '—'} معلن`,
      caseTypeNames(b),
      b.statusAr,
      b.head?.socialStatusAr ?? '',
      `مسجّلة منذ ${formatDateOnly(b.registeredOn)}`,
    ]
      .filter(Boolean)
      .join(' · ');
  });
  protected readonly notFound = computed(() => {
    const e = this.detail.error() as { status?: number } | undefined;
    return !!e && (e.status === 404 || e.status === 403);
  });

  private readonly permissions = inject(PermissionService);
  /** V3: the «مدمجة في» link only when the caller may open a family. */
  protected readonly canOpenFamily = computed(() => canOpen('/beneficiaries', (p) => this.permissions.has(p)));

  protected back(): void {
    void this.router.navigateByUrl('/beneficiaries');
  }
}
