-- AlterTable
ALTER TABLE "cod_collections" ADD COLUMN     "due_centavos" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "note" TEXT;

-- AlterTable
ALTER TABLE "deliveries" ADD COLUMN     "escalated_at" TIMESTAMPTZ(3),
ADD COLUMN     "search_radius_m" INTEGER,
ADD COLUMN     "search_started_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "delivery_legs" ADD COLUMN     "otp_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "otp_enc" TEXT;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "delivery_otp_required" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "dispatch_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "riders" ADD COLUMN     "trust_score" INTEGER NOT NULL DEFAULT 50,
ADD COLUMN     "trust_score_override" INTEGER,
ADD COLUMN     "trust_score_updated_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "dispatch_attempts" (
    "id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "order_id" UUID,
    "rider_id" UUID,
    "offer_id" UUID,
    "round" INTEGER NOT NULL DEFAULT 1,
    "radius_m" INTEGER NOT NULL,
    "rank" INTEGER,
    "distance_m" INTEGER,
    "outcome" TEXT NOT NULL,
    "reason" TEXT,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),
    "metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "dispatch_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dispatch_attempts_delivery_id_started_at_idx" ON "dispatch_attempts"("delivery_id", "started_at");

-- CreateIndex
CREATE INDEX "dispatch_attempts_rider_id_started_at_idx" ON "dispatch_attempts"("rider_id", "started_at");

-- CreateIndex
CREATE INDEX "dispatch_attempts_order_id_idx" ON "dispatch_attempts"("order_id");

-- CreateIndex
CREATE INDEX "dispatch_attempts_offer_id_idx" ON "dispatch_attempts"("offer_id");

-- CreateIndex
CREATE INDEX "dispatch_attempts_outcome_idx" ON "dispatch_attempts"("outcome");

-- CreateIndex
CREATE INDEX "deliveries_status_search_started_at_idx" ON "deliveries"("status", "search_started_at");

-- CreateIndex
CREATE INDEX "delivery_offers_status_expires_at_idx" ON "delivery_offers"("status", "expires_at");

-- CreateIndex
CREATE INDEX "orders_status_dispatch_at_idx" ON "orders"("status", "dispatch_at");

-- AddForeignKey
ALTER TABLE "dispatch_attempts" ADD CONSTRAINT "dispatch_attempts_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_attempts" ADD CONSTRAINT "dispatch_attempts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_attempts" ADD CONSTRAINT "dispatch_attempts_rider_id_fkey" FOREIGN KEY ("rider_id") REFERENCES "riders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_attempts" ADD CONSTRAINT "dispatch_attempts_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "delivery_offers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
