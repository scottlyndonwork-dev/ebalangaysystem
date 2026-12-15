-- Pay for failed deliveries. Null: not a failed delivery, or it failed before pickup.
ALTER TABLE "orders" ADD COLUMN "failed_at" TIMESTAMPTZ(3),
ADD COLUMN "failure_pay" TEXT;

CREATE INDEX "orders_failure_pay_idx" ON "orders"("failure_pay");

ALTER TABLE orders ADD CONSTRAINT orders_failure_pay_chk CHECK (
  failure_pay IS NULL OR (status = 'failed' AND failure_pay IN ('paid', 'review', 'declined'))
);
