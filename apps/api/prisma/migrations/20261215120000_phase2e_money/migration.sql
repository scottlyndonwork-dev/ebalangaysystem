-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WalletTransactionType" ADD VALUE 'commission';
ALTER TYPE "WalletTransactionType" ADD VALUE 'fee';
ALTER TYPE "WalletTransactionType" ADD VALUE 'tip';
ALTER TYPE "WalletTransactionType" ADD VALUE 'bonus';
ALTER TYPE "WalletTransactionType" ADD VALUE 'cod';
ALTER TYPE "WalletTransactionType" ADD VALUE 'donation';

-- DropIndex
DROP INDEX "payouts_status_idx";

-- AlterTable
ALTER TABLE "donations" ADD COLUMN     "barangay" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "collected_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "settlements" ADD COLUMN     "closed_at" TIMESTAMPTZ(3),
ADD COLUMN     "cutoff_at" TIMESTAMPTZ(3),
ADD COLUMN     "paid_at" TIMESTAMPTZ(3),
ADD COLUMN     "statement_file_key" TEXT;

-- AlterTable
ALTER TABLE "settlement_items" ADD COLUMN     "wallet_transaction_id" UUID;

-- AlterTable
ALTER TABLE "payouts" ADD COLUMN     "fee_centavos" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "payout_account_id" UUID,
ADD COLUMN     "provider" TEXT NOT NULL DEFAULT 'manual',
ADD COLUMN     "review_reason" TEXT,
ADD COLUMN     "reviewed_at" TIMESTAMPTZ(3),
ADD COLUMN     "reviewed_by_id" UUID,
ADD COLUMN     "scheduled_for" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "points_earned" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "refunds" ADD COLUMN     "destination" TEXT NOT NULL DEFAULT 'original',
ADD COLUMN     "funded_by" TEXT NOT NULL DEFAULT 'platform',
ADD COLUMN     "note" TEXT,
ALTER COLUMN "payment_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "points_accounts" ADD COLUMN     "last_activity_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "payout_accounts" (
    "id" UUID NOT NULL,
    "payee_type" "PayeeType" NOT NULL,
    "merchant_id" UUID,
    "rider_id" UUID,
    "method" TEXT NOT NULL,
    "bank_code" TEXT,
    "account_name" TEXT NOT NULL,
    "account_number_enc" TEXT NOT NULL,
    "account_last4" TEXT NOT NULL,
    "account_hash" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "payout_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_rules" (
    "business_type" "BusinessType" NOT NULL,
    "commission_bps" INTEGER NOT NULL,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("business_type")
);

-- CreateTable
CREATE TABLE "points_events" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "multiplier_bps" INTEGER NOT NULL,
    "merchant_id" UUID,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "points_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payout_accounts_merchant_id_idx" ON "payout_accounts"("merchant_id");

-- CreateIndex
CREATE INDEX "payout_accounts_rider_id_idx" ON "payout_accounts"("rider_id");

-- CreateIndex
CREATE INDEX "payout_accounts_account_hash_idx" ON "payout_accounts"("account_hash");

-- CreateIndex
CREATE INDEX "points_events_is_active_starts_at_ends_at_idx" ON "points_events"("is_active", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "points_events_merchant_id_idx" ON "points_events"("merchant_id");

-- CreateIndex
CREATE INDEX "donations_city_barangay_collected_at_idx" ON "donations"("city", "barangay", "collected_at");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_items_wallet_transaction_id_key" ON "settlement_items"("wallet_transaction_id");

-- CreateIndex
CREATE INDEX "payouts_status_scheduled_for_idx" ON "payouts"("status", "scheduled_for");

-- CreateIndex
CREATE INDEX "payouts_payout_account_id_idx" ON "payouts"("payout_account_id");

-- CreateIndex
CREATE INDEX "points_accounts_last_activity_at_idx" ON "points_accounts"("last_activity_at");

-- AddForeignKey
ALTER TABLE "settlement_items" ADD CONSTRAINT "settlement_items_wallet_transaction_id_fkey" FOREIGN KEY ("wallet_transaction_id") REFERENCES "wallet_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_payout_account_id_fkey" FOREIGN KEY ("payout_account_id") REFERENCES "payout_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_accounts" ADD CONSTRAINT "payout_accounts_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_accounts" ADD CONSTRAINT "payout_accounts_rider_id_fkey" FOREIGN KEY ("rider_id") REFERENCES "riders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "points_events" ADD CONSTRAINT "points_events_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------
-- Raw SQL Prisma cannot model
-- ---------------------------------------------------------------------------------------

ALTER TABLE refunds ADD CONSTRAINT refunds_destination_chk CHECK (
  destination IN ('original', 'wallet', 'manual') AND (destination <> 'original' OR payment_id IS NOT NULL));
ALTER TABLE refunds ADD CONSTRAINT refunds_funded_by_chk CHECK (funded_by IN ('platform', 'merchant', 'rider'));
ALTER TABLE payouts ADD CONSTRAINT payouts_fee_chk CHECK (fee_centavos >= 0);
ALTER TABLE commission_rules ADD CONSTRAINT commission_rules_bps_chk CHECK (commission_bps BETWEEN 0 AND 10000);
ALTER TABLE points_events ADD CONSTRAINT points_events_multiplier_chk CHECK (multiplier_bps > 10000);
ALTER TABLE points_events ADD CONSTRAINT points_events_dates_chk CHECK (ends_at > starts_at);
ALTER TABLE payout_accounts ADD CONSTRAINT payout_accounts_payee_chk CHECK (
  (payee_type = 'merchant' AND merchant_id IS NOT NULL AND rider_id IS NULL)
  OR (payee_type = 'rider' AND rider_id IS NOT NULL AND merchant_id IS NULL));

-- One default payout account per payee.
CREATE UNIQUE INDEX payout_accounts_one_default_merchant ON payout_accounts (merchant_id)
  WHERE is_default AND deleted_at IS NULL AND merchant_id IS NOT NULL;
CREATE UNIQUE INDEX payout_accounts_one_default_rider ON payout_accounts (rider_id)
  WHERE is_default AND deleted_at IS NULL AND rider_id IS NOT NULL;

ALTER TABLE payout_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE payout_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY merchant_isolation ON payout_accounts
  USING (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id())
  WITH CHECK (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id());

-- Platform-wide events (merchant_id null) are readable by every store, writable by none.
ALTER TABLE points_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE points_events FORCE ROW LEVEL SECURITY;
CREATE POLICY merchant_read ON points_events FOR SELECT
  USING (app_current_merchant_id() IS NULL OR merchant_id IS NULL OR merchant_id = app_current_merchant_id());
CREATE POLICY merchant_write ON points_events
  USING (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id())
  WITH CHECK (app_current_merchant_id() IS NULL OR merchant_id = app_current_merchant_id());

-- Inactivity expiry needs a starting point for existing accounts.
UPDATE points_accounts a SET last_activity_at = COALESCE(
  (SELECT max(t.created_at) FROM points_transactions t WHERE t.account_id = a.id AND t.type IN ('earn', 'redeem')),
  now());
