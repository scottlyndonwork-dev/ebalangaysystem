import type { AdSpend, AdSpendQuery } from '@ebalangay/shared';
import type { Tx } from '../../db.js';
import { resolveRange } from '../analytics/service.js';

/** Paid ad taps in a range of Manila days (default the last 30), per campaign. */
export async function adSpend(
  tx: Tx,
  merchantId: string,
  q: AdSpendQuery,
  now = new Date(),
): Promise<AdSpend> {
  const { current } = resolveRange(q, now);
  const rows = await tx.$queryRaw<{ id: string; name: string; taps: bigint; spent: bigint }[]>`
    SELECT c.id, c.name, count(*)::bigint AS taps, sum(i.charged_centavos)::bigint AS spent
    FROM ad_impressions i
    JOIN ad_campaigns c ON c.id = i.campaign_id
    WHERE c.merchant_id = ${merchantId}::uuid
      AND i.kind = 'click'
      AND i.charged_centavos > 0
      AND i.occurred_at >= ${current.start}
      AND i.occurred_at < ${current.end}
    GROUP BY c.id, c.name
    ORDER BY spent DESC, c.id`;
  const campaigns = rows.map((r) => ({
    id: r.id,
    name: r.name,
    taps: Number(r.taps),
    spentCentavos: Number(r.spent),
  }));
  return {
    from: current.from,
    to: current.to,
    totalCentavos: campaigns.reduce((a, c) => a + c.spentCentavos, 0),
    taps: campaigns.reduce((a, c) => a + c.taps, 0),
    campaigns,
  };
}
