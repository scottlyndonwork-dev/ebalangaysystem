-- Phase 2F part A: trust scores, COD block, review flags, ticket SLA.
-- AlterTable
ALTER TABLE "merchants" ADD COLUMN     "trust_score_override" INTEGER,
ADD COLUMN     "trust_score_updated_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "failure_reason" TEXT;

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "first_responded_at" TIMESTAMPTZ(3),
ADD COLUMN     "first_response_due_at" TIMESTAMPTZ(3),
ADD COLUMN     "requester_role" "UserRole" NOT NULL DEFAULT 'customer',
ADD COLUMN     "resolution_due_at" TIMESTAMPTZ(3),
ADD COLUMN     "waiting_since" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "cod_block_lifted_at" TIMESTAMPTZ(3),
ADD COLUMN     "cod_blocked_at" TIMESTAMPTZ(3),
ADD COLUMN     "trust_score" INTEGER NOT NULL DEFAULT 50,
ADD COLUMN     "trust_score_override" INTEGER,
ADD COLUMN     "trust_score_updated_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "review_flags" (
    "id" UUID NOT NULL,
    "review_id" UUID NOT NULL,
    "reporter_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_flags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "review_flags_status_created_at_idx" ON "review_flags"("status", "created_at");

-- CreateIndex
CREATE INDEX "review_flags_reporter_id_idx" ON "review_flags"("reporter_id");

-- CreateIndex
CREATE UNIQUE INDEX "review_flags_review_id_reporter_id_key" ON "review_flags"("review_id", "reporter_id");

-- CreateIndex
CREATE INDEX "tickets_status_resolution_due_at_idx" ON "tickets"("status", "resolution_due_at");

-- CreateIndex
CREATE INDEX "users_cod_blocked_at_idx" ON "users"("cod_blocked_at");

-- AddForeignKey
ALTER TABLE "review_flags" ADD CONSTRAINT "review_flags_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The reason was stored only as text ("reason" or "reason: note").
UPDATE orders SET failure_reason = split_part(cancel_reason, ':', 1)
WHERE status = 'failed' AND split_part(cancel_reason, ':', 1) IN
  ('customer_unreachable', 'customer_refused', 'wrong_address', 'unsafe_location', 'item_damaged', 'other');

ALTER TABLE orders ADD CONSTRAINT orders_failure_reason_chk CHECK (
  failure_reason IS NULL OR (status = 'failed' AND failure_reason IN
    ('customer_unreachable', 'customer_refused', 'wrong_address', 'unsafe_location', 'item_damaged', 'other'))
);
ALTER TABLE users ADD CONSTRAINT users_trust_score_chk CHECK (
  trust_score BETWEEN 0 AND 100 AND (trust_score_override IS NULL OR trust_score_override BETWEEN 0 AND 100)
);
ALTER TABLE merchants ADD CONSTRAINT merchants_trust_score_override_chk CHECK (
  trust_score_override IS NULL OR trust_score_override BETWEEN 0 AND 100
);
ALTER TABLE review_flags ADD CONSTRAINT review_flags_status_chk CHECK (
  status IN ('open', 'dismissed', 'upheld') AND (status = 'open') = (resolved_at IS NULL)
);
ALTER TABLE review_flags ADD CONSTRAINT review_flags_reason_chk CHECK (
  reason IN ('spam', 'abusive', 'fake', 'private_info', 'off_topic', 'other')
);

-- Second layer: a store sees only flags on its own reviews (same policy as review_replies).
ALTER TABLE review_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_flags FORCE ROW LEVEL SECURITY;
CREATE POLICY merchant_isolation ON review_flags
  USING (app_current_merchant_id() IS NULL OR EXISTS (SELECT 1 FROM reviews p WHERE p.id = review_flags.review_id))
  WITH CHECK (app_current_merchant_id() IS NULL OR EXISTS (SELECT 1 FROM reviews p WHERE p.id = review_flags.review_id));
