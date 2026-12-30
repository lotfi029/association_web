import { firstValueFrom } from 'rxjs';
import type { SpnPaymentItem } from '@data/sponsors/models/spn.model';
import type { SpnApiService } from '@data/sponsors/spn-api.service';

/** PTY close-out B: after «تأكيد», re-reads that payment and says whether its income was posted or waits in Finance (an inactive
 * sponsor's payment is kept as a Draft even with an account). */
export async function confirmedText(api: SpnApiService, payment: SpnPaymentItem): Promise<string> {
  let state: string | null | undefined;
  try {
    const page = await firstValueFrom(api.payments({ sponsorshipId: payment.sponsorshipId, page: 0, pageSize: 500 }));
    state = page.items.find((p) => p.id === payment.id)?.financeState;
  } catch {
    state = null;
  }
  return state === 'Posted' ? 'أُكّدت الدفعة ورُحّلت.' : 'أُكّدت الدفعة — بانتظار الترحيل في المالية.';
}
