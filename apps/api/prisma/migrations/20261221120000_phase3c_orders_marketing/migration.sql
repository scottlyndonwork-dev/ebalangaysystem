-- Phase 3C: store discounts, messages to followers, ad pictures, order list indexes.
-- AlterTable
ALTER TABLE "ad_campaigns" ADD COLUMN     "creative_url" TEXT;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "discount_id" UUID;

-- CreateTable
CREATE TABLE "follower_pushes" (
    "id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "recipient_count" INTEGER NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "follower_pushes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discounts" (
    "id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "product_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "percent_bps" INTEGER,
    "amount_centavos" BIGINT,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "follower_pushes_merchant_id_created_at_idx" ON "follower_pushes"("merchant_id", "created_at");

-- CreateIndex
CREATE INDEX "discounts_merchant_id_status_starts_at_idx" ON "discounts"("merchant_id", "status", "starts_at");

-- CreateIndex
CREATE INDEX "discounts_status_starts_at_idx" ON "discounts"("status", "starts_at");

-- CreateIndex
CREATE INDEX "discounts_status_ends_at_idx" ON "discounts"("status", "ends_at");

-- CreateIndex
CREATE INDEX "orders_merchant_id_payment_method_placed_at_idx" ON "orders"("merchant_id", "payment_method", "placed_at");

-- CreateIndex
CREATE INDEX "orders_merchant_id_customer_id_placed_at_idx" ON "orders"("merchant_id", "customer_id", "placed_at");

-- CreateIndex
CREATE INDEX "order_items_discount_id_idx" ON "order_items"("discount_id");

-- AddForeignKey
ALTER TABLE "follower_pushes" ADD CONSTRAINT "follower_pushes_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discounts" ADD CONSTRAINT "discounts_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_discount_id_fkey" FOREIGN KEY ("discount_id") REFERENCES "discounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;


ALTER TABLE discounts ADD CONSTRAINT discounts_chk CHECK (
  ends_at > starts_at
  AND status IN ('scheduled', 'live', 'ended', 'cancelled')
  AND (percent_bps IS NULL) <> (amount_centavos IS NULL)
  AND (percent_bps IS NULL OR percent_bps BETWEEN 1 AND 9000)
  AND (amount_centavos IS NULL OR amount_centavos > 0)
  AND ((scope = 'store' AND cardinality(product_ids) = 0) OR (scope = 'products' AND cardinality(product_ids) > 0))
);
ALTER TABLE order_items ADD CONSTRAINT order_items_one_price_cut_chk CHECK (
  flash_sale_event_id IS NULL OR discount_id IS NULL
);
ALTER TABLE follower_pushes ADD CONSTRAINT follower_pushes_chk CHECK (recipient_count >= 0);

-- Second layer: a store sees only its own discounts and messages.
ALTER TABLE discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE discounts FORCE ROW LEVEL SECURITY;
CREATE POLICY merchant_isolation ON discounts
  USING (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id())
  WITH CHECK (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id());

ALTER TABLE follower_pushes ENABLE ROW LEVEL SECURITY;
ALTER TABLE follower_pushes FORCE ROW LEVEL SECURITY;
CREATE POLICY merchant_isolation ON follower_pushes
  USING (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id())
  WITH CHECK (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id());
