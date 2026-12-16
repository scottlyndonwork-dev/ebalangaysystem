-- Phase 3B: subcategories, featured/archived/wholesale-only products, wholesale switch, AI call log.
-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "parent_id" UUID;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "archived_at" TIMESTAMPTZ(3),
ADD COLUMN     "event_version" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "is_featured" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_wholesale_only" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "wholesale_enabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "merchants" ADD COLUMN     "wholesale_enabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ai_calls" (
    "id" UUID NOT NULL,
    "feature" TEXT NOT NULL,
    "merchant_id" UUID,
    "user_id" UUID,
    "model" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micros_usd" BIGINT NOT NULL DEFAULT 0,
    "duration_ms" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_calls_merchant_id_feature_created_at_idx" ON "ai_calls"("merchant_id", "feature", "created_at");

-- CreateIndex
CREATE INDEX "ai_calls_feature_created_at_idx" ON "ai_calls"("feature", "created_at");

-- CreateIndex
CREATE INDEX "ai_calls_user_id_idx" ON "ai_calls"("user_id");

-- CreateIndex
CREATE INDEX "categories_parent_id_idx" ON "categories"("parent_id");

-- CreateIndex
CREATE INDEX "products_merchant_id_is_featured_idx" ON "products"("merchant_id", "is_featured");

-- CreateIndex
CREATE INDEX "products_merchant_id_archived_at_idx" ON "products"("merchant_id", "archived_at");

-- CreateIndex
CREATE INDEX "orders_merchant_id_type_placed_at_idx" ON "orders"("merchant_id", "type", "placed_at");

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Products that already have wholesale prices keep selling at them.
UPDATE products SET wholesale_enabled = true
WHERE EXISTS (SELECT 1 FROM wholesale_prices w WHERE w.product_id = products.id);

ALTER TABLE categories ADD CONSTRAINT categories_parent_chk CHECK (parent_id <> id);
ALTER TABLE products ADD CONSTRAINT products_wholesale_only_chk CHECK (wholesale_enabled OR NOT is_wholesale_only);
ALTER TABLE ai_calls ADD CONSTRAINT ai_calls_chk CHECK (input_tokens >= 0 AND output_tokens >= 0 AND cost_micros_usd >= 0 AND duration_ms >= 0);

-- Second layer: a store sees only its own calls.
ALTER TABLE ai_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_calls FORCE ROW LEVEL SECURITY;
CREATE POLICY merchant_isolation ON ai_calls
  USING (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id())
  WITH CHECK (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id());
