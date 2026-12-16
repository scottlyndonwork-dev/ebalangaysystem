-- Phase 2F part C: surge bonus estimates, rider challenges and streaks, habits, forecasts, ads.
-- DropIndex
DROP INDEX "ad_impressions_campaign_id_occurred_at_idx";

-- DropIndex
DROP INDEX "ad_impressions_user_id_idx";

-- DropIndex
DROP INDEX "challenge_progress_rider_id_idx";

-- AlterTable
ALTER TABLE "ad_campaigns" ADD COLUMN     "admin_note" TEXT,
ADD COLUMN     "barangays" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "headline" TEXT,
ADD COLUMN     "paused_reason" TEXT,
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "zone_ids" UUID[] DEFAULT ARRAY[]::UUID[];

-- AlterTable
ALTER TABLE "ad_impressions" ADD COLUMN     "barangay" TEXT,
ADD COLUMN     "charged_centavos" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "dedupe_key" TEXT,
ADD COLUMN     "order_id" UUID,
ADD COLUMN     "zone_id" UUID;
UPDATE ad_impressions SET dedupe_key = 'old:' || id;
ALTER TABLE "ad_impressions" ALTER COLUMN "dedupe_key" SET NOT NULL;

-- AlterTable
ALTER TABLE "riders" ADD COLUMN     "best_streak_days" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "streak_days" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "streak_through" DATE;

-- AlterTable
ALTER TABLE "challenges" ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "period" TEXT NOT NULL DEFAULT 'once';

-- AlterTable
ALTER TABLE "challenge_progress" DROP CONSTRAINT "challenge_progress_pkey",
ADD COLUMN     "period_start" DATE,
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE challenge_progress p SET period_start = (c.starts_at AT TIME ZONE 'Asia/Manila')::date
FROM challenges c WHERE c.id = p.challenge_id;
ALTER TABLE "challenge_progress" ALTER COLUMN "period_start" SET NOT NULL,
ADD CONSTRAINT "challenge_progress_pkey" PRIMARY KEY ("challenge_id", "rider_id", "period_start");

-- AlterTable
ALTER TABLE "badges" ADD COLUMN     "metric" TEXT,
ADD COLUMN     "sort_order" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "threshold" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "surge_rules" ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "surge_events" ADD COLUMN     "bonus_centavos" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "inventory_forecasts" (
    "product_id" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "merchant_id" UUID NOT NULL,
    "avg_quantity" DECIMAL(10,2) NOT NULL,
    "weeks" INTEGER NOT NULL,
    "computed_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inventory_forecasts_pkey" PRIMARY KEY ("product_id","weekday")
);

-- CreateTable
CREATE TABLE "customer_habits" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "hour" INTEGER NOT NULL,
    "minute_of_day" INTEGER NOT NULL,
    "order_id" UUID NOT NULL,
    "order_count" INTEGER NOT NULL,
    "dismissed_until" TIMESTAMPTZ(3),
    "computed_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customer_habits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inventory_forecasts_merchant_id_weekday_idx" ON "inventory_forecasts"("merchant_id", "weekday");

-- CreateIndex
CREATE INDEX "customer_habits_merchant_id_idx" ON "customer_habits"("merchant_id");

-- CreateIndex
CREATE INDEX "customer_habits_order_id_idx" ON "customer_habits"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_habits_user_id_weekday_hour_key" ON "customer_habits"("user_id", "weekday", "hour");

-- CreateIndex
CREATE UNIQUE INDEX "ad_impressions_dedupe_key_key" ON "ad_impressions"("dedupe_key");

-- CreateIndex
CREATE INDEX "ad_impressions_campaign_id_kind_occurred_at_idx" ON "ad_impressions"("campaign_id", "kind", "occurred_at");

-- CreateIndex
CREATE INDEX "ad_impressions_user_id_kind_occurred_at_idx" ON "ad_impressions"("user_id", "kind", "occurred_at");

-- CreateIndex
CREATE INDEX "ad_impressions_order_id_idx" ON "ad_impressions"("order_id");

-- CreateIndex
CREATE INDEX "orders_rider_id_delivered_at_idx" ON "orders"("rider_id", "delivered_at");

-- CreateIndex
CREATE INDEX "orders_status_delivered_at_idx" ON "orders"("status", "delivered_at");

-- CreateIndex
CREATE INDEX "challenge_progress_rider_id_period_start_idx" ON "challenge_progress"("rider_id", "period_start");

-- CreateIndex
CREATE INDEX "surge_events_zone_id_ends_at_idx" ON "surge_events"("zone_id", "ends_at");

-- AddForeignKey
ALTER TABLE "inventory_forecasts" ADD CONSTRAINT "inventory_forecasts_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_forecasts" ADD CONSTRAINT "inventory_forecasts_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_habits" ADD CONSTRAINT "customer_habits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_habits" ADD CONSTRAINT "customer_habits_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_habits" ADD CONSTRAINT "customer_habits_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_impressions" ADD CONSTRAINT "ad_impressions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE surge_rules ADD CONSTRAINT surge_rules_trigger_chk CHECK (
  trigger IN ('manual', 'demand_ratio', 'weather', 'schedule')
);
ALTER TABLE surge_events ADD CONSTRAINT surge_events_chk CHECK (
  bonus_centavos >= 0 AND (ends_at IS NULL OR ends_at >= starts_at)
);

ALTER TABLE riders ADD CONSTRAINT riders_streak_chk CHECK (
  streak_days >= 0 AND best_streak_days >= streak_days
);
ALTER TABLE challenges ADD CONSTRAINT challenges_chk CHECK (
  period IN ('daily', 'weekly', 'once')
  AND metric IN ('deliveries', 'online_hours', 'peak_deliveries', 'five_star_reviews')
  AND target >= 1 AND reward_centavos > 0 AND ends_at > starts_at
);
ALTER TABLE challenge_progress ADD CONSTRAINT challenge_progress_chk CHECK (
  progress >= 0 AND (rewarded_at IS NULL OR completed_at IS NOT NULL)
);
ALTER TABLE badges ADD CONSTRAINT badges_chk CHECK (
  (metric IS NULL OR metric IN ('deliveries', 'streak_days', 'five_star_week', 'rain_deliveries'))
  AND threshold >= 1
);

ALTER TABLE customer_habits ADD CONSTRAINT customer_habits_chk CHECK (
  weekday BETWEEN 0 AND 6 AND hour BETWEEN 0 AND 23 AND minute_of_day BETWEEN 0 AND 1439 AND order_count >= 1
);
ALTER TABLE inventory_forecasts ADD CONSTRAINT inventory_forecasts_chk CHECK (
  weekday BETWEEN 0 AND 6 AND weeks BETWEEN 1 AND 4 AND avg_quantity >= 0
);

-- A campaign can never be charged past its budget.
ALTER TABLE ad_campaigns ADD CONSTRAINT ad_campaigns_chk CHECK (
  placement IN ('home_banner', 'search_top', 'category_top', 'store_list')
  AND status IN ('draft', 'active', 'paused', 'ended', 'stopped')
  AND (paused_reason IS NULL OR paused_reason IN ('store', 'budget', 'balance'))
  AND bid_centavos > 0 AND budget_centavos >= bid_centavos
  AND spent_centavos BETWEEN 0 AND budget_centavos AND ends_at > starts_at
);
ALTER TABLE ad_impressions ADD CONSTRAINT ad_impressions_chk CHECK (
  kind IN ('impression', 'click', 'conversion')
  AND charged_centavos >= 0 AND (kind = 'click' OR charged_centavos = 0)
);

-- Milestone badges, awarded by the worker.
INSERT INTO badges (id, slug, name, metric, threshold, sort_order) VALUES
  (gen_random_uuid(), 'first_delivery', 'First Delivery', 'deliveries', 1, 1),
  (gen_random_uuid(), 'deliveries_100', '100 Deliveries', 'deliveries', 100, 2),
  (gen_random_uuid(), 'deliveries_500', '500 Deliveries', 'deliveries', 500, 3),
  (gen_random_uuid(), 'deliveries_1000', '1,000 Deliveries', 'deliveries', 1000, 4),
  (gen_random_uuid(), 'streak_7', '7-Day Streak', 'streak_days', 7, 5),
  (gen_random_uuid(), 'streak_30', '30-Day Streak', 'streak_days', 30, 6),
  (gen_random_uuid(), 'five_star_week', 'Five-Star Week', 'five_star_week', 5, 7),
  (gen_random_uuid(), 'rainy_day_hero', 'Rainy Day Hero', 'rain_deliveries', 10, 8)
ON CONFLICT (slug) DO UPDATE
  SET metric = EXCLUDED.metric, threshold = EXCLUDED.threshold, sort_order = EXCLUDED.sort_order;

-- Second layer: a store sees only its own forecasts and ad results.
ALTER TABLE inventory_forecasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_forecasts FORCE ROW LEVEL SECURITY;
CREATE POLICY merchant_isolation ON inventory_forecasts
  USING (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id())
  WITH CHECK (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id());

ALTER TABLE ad_impressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ad_impressions FORCE ROW LEVEL SECURITY;
CREATE POLICY merchant_isolation ON ad_impressions
  USING (app_current_merchant_id() IS NULL OR EXISTS (SELECT 1 FROM ad_campaigns p WHERE p.id = ad_impressions.campaign_id))
  WITH CHECK (app_current_merchant_id() IS NULL OR EXISTS (SELECT 1 FROM ad_campaigns p WHERE p.id = ad_impressions.campaign_id));

-- Customer habits are private: no store may read them.
ALTER TABLE customer_habits ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_habits FORCE ROW LEVEL SECURITY;
CREATE POLICY no_merchant_access ON customer_habits
  USING (app_current_merchant_id() IS NULL) WITH CHECK (app_current_merchant_id() IS NULL);
