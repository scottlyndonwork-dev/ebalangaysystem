-- Phase 3D: subscription billing writes one invoice per paid period.

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "period_end" TIMESTAMPTZ(3),
ADD COLUMN     "period_start" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "invoices_subscription_id_period_start_key" ON "invoices"("subscription_id", "period_start");

ALTER TABLE invoices ADD CONSTRAINT invoices_chk CHECK (
  amount_centavos >= 0
  AND (period_start IS NULL) = (period_end IS NULL)
  AND (period_end IS NULL OR period_end > period_start)
);

-- Invoice numbers: INV-YYYY-000001, never reused even when a transaction rolls back.
CREATE SEQUENCE invoice_number_seq AS BIGINT START 1;
