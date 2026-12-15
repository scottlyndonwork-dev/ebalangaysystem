-- Phase 2F part B: voucher segments, store flash sales, referral kinds and review, story views.
-- DropIndex
DROP INDEX "referrals_referee_id_key";

-- DropIndex
DROP INDEX "referrals_status_idx";

-- AlterTable
ALTER TABLE "stories" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "pushed_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "flash_sale_events" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "join_by" TIMESTAMPTZ(3),
ADD COLUMN     "merchant_id" UUID,
ADD COLUMN     "min_discount_bps" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "flash_sale_merchants" ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "joined_by_id" UUID;

-- AlterTable
ALTER TABLE "merchants" ADD COLUMN     "referral_code" TEXT;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "flash_sale_event_id" UUID,
ADD COLUMN     "original_unit_price_centavos" BIGINT;

-- AlterTable
ALTER TABLE "vouchers" ADD COLUMN     "is_public" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "segment" TEXT NOT NULL DEFAULT 'everyone';
UPDATE vouchers SET segment = 'new_customers' WHERE new_users_only;
ALTER TABLE "vouchers" DROP COLUMN "new_users_only";

-- AlterTable
ALTER TABLE "referrals" ADD COLUMN     "flag_reasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'customer',
ADD COLUMN     "qualified_at" TIMESTAMPTZ(3),
ADD COLUMN     "referee_key" TEXT,
ADD COLUMN     "referee_merchant_id" UUID,
ADD COLUMN     "referrer_merchant_id" UUID,
ADD COLUMN     "review_note" TEXT,
ADD COLUMN     "reviewed_at" TIMESTAMPTZ(3),
ADD COLUMN     "reviewed_by_id" UUID,
ADD COLUMN     "reward_centavos" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "reward_points" INTEGER NOT NULL DEFAULT 0;
UPDATE referrals SET referee_key = 'customer:' || referee_id;
ALTER TABLE "referrals" ALTER COLUMN "referee_key" SET NOT NULL;

-- CreateTable
CREATE TABLE "story_views" (
    "story_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "viewed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "story_views_pkey" PRIMARY KEY ("story_id","user_id")
);

-- CreateIndex
CREATE INDEX "story_views_user_id_idx" ON "story_views"("user_id");

-- CreateIndex
CREATE INDEX "flash_sale_events_merchant_id_idx" ON "flash_sale_events"("merchant_id");

-- CreateIndex
CREATE UNIQUE INDEX "merchants_referral_code_key" ON "merchants"("referral_code");

-- CreateIndex
CREATE INDEX "order_items_flash_sale_event_id_idx" ON "order_items"("flash_sale_event_id");

-- CreateIndex
CREATE UNIQUE INDEX "referrals_referee_key_key" ON "referrals"("referee_key");

-- CreateIndex
CREATE INDEX "referrals_referee_id_idx" ON "referrals"("referee_id");

-- CreateIndex
CREATE INDEX "referrals_referrer_merchant_id_idx" ON "referrals"("referrer_merchant_id");

-- CreateIndex
CREATE INDEX "referrals_referee_merchant_id_idx" ON "referrals"("referee_merchant_id");

-- CreateIndex
CREATE INDEX "referrals_status_kind_idx" ON "referrals"("status", "kind");

-- AddForeignKey
ALTER TABLE "story_views" ADD CONSTRAINT "story_views_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "stories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "story_views" ADD CONSTRAINT "story_views_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flash_sale_events" ADD CONSTRAINT "flash_sale_events_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_flash_sale_event_id_fkey" FOREIGN KEY ("flash_sale_event_id") REFERENCES "flash_sale_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referrer_merchant_id_fkey" FOREIGN KEY ("referrer_merchant_id") REFERENCES "merchants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referee_merchant_id_fkey" FOREIGN KEY ("referee_merchant_id") REFERENCES "merchants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE vouchers ADD CONSTRAINT vouchers_segment_chk CHECK (
  segment IN ('everyone', 'new_customers', 'lapsed', 'loyal', 'followers')
  AND (segment <> 'followers' OR merchant_id IS NOT NULL)
);
-- A store can only pay for its own voucher.
ALTER TABLE vouchers ADD CONSTRAINT vouchers_funding_chk CHECK (funding <> 'merchant' OR merchant_id IS NOT NULL);
ALTER TABLE vouchers ADD CONSTRAINT vouchers_limits_chk CHECK (
  per_user_limit >= 1 AND (usage_limit IS NULL OR usage_limit >= 1) AND used_count >= 0 AND min_spend_centavos >= 0
  AND (max_discount_centavos IS NULL OR max_discount_centavos > 0)
);

ALTER TABLE flash_sale_events ADD CONSTRAINT flash_sale_events_chk CHECK (
  ends_at > starts_at AND min_discount_bps BETWEEN 0 AND 9000
  AND status IN ('scheduled', 'live', 'ended', 'cancelled')
  AND (join_by IS NULL OR join_by <= ends_at)
);
ALTER TABLE flash_sale_merchants ADD CONSTRAINT flash_sale_merchants_discount_chk CHECK (discount_bps BETWEEN 1 AND 9000);
ALTER TABLE order_items ADD CONSTRAINT order_items_original_price_chk CHECK (
  original_unit_price_centavos IS NULL OR original_unit_price_centavos >= unit_price_centavos
);

ALTER TABLE referrals ADD CONSTRAINT referrals_chk CHECK (
  kind IN ('customer', 'rider', 'merchant')
  AND status IN ('pending', 'review', 'rewarded', 'rejected')
  AND (kind = 'merchant') = (referrer_merchant_id IS NOT NULL AND referee_merchant_id IS NOT NULL)
  AND (referrer_merchant_id IS NULL OR referrer_merchant_id <> referee_merchant_id)
  AND referrer_id <> referee_id
  AND reward_points >= 0 AND reward_centavos >= 0
  AND (status = 'rewarded') = (rewarded_at IS NOT NULL)
);

-- Second layer: a store sees platform sales and its own, and writes only its own.
ALTER TABLE flash_sale_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE flash_sale_events FORCE ROW LEVEL SECURITY;
CREATE POLICY merchant_isolation ON flash_sale_events
  USING (app_current_merchant_id() IS NULL OR merchant_id IS NULL OR merchant_id = app_current_merchant_id())
  WITH CHECK (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id());

-- A store sees referrals it made or was brought in by.
ALTER TABLE referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE referrals FORCE ROW LEVEL SECURITY;
CREATE POLICY merchant_isolation ON referrals
  USING (app_current_merchant_id() IS NULL OR app_current_merchant_id() IN (referrer_merchant_id, referee_merchant_id))
  WITH CHECK (app_current_merchant_id() IS NULL OR app_current_merchant_id() IN (referrer_merchant_id, referee_merchant_id));

ALTER TABLE story_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE story_views FORCE ROW LEVEL SECURITY;
CREATE POLICY merchant_isolation ON story_views
  USING (app_current_merchant_id() IS NULL OR EXISTS (SELECT 1 FROM stories p WHERE p.id = story_views.story_id))
  WITH CHECK (app_current_merchant_id() IS NULL OR EXISTS (SELECT 1 FROM stories p WHERE p.id = story_views.story_id));
