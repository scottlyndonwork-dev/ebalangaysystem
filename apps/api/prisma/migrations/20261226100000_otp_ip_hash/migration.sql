-- OTP requests keep an HMAC of the requester's IP instead of the address (waitlist privacy rule).
-- Dropping the column deletes the raw addresses already stored; the rows are short-lived codes.
-- DropIndex
DROP INDEX "otp_requests_ip_created_at_idx";

-- AlterTable
ALTER TABLE "otp_requests" DROP COLUMN "ip",
ADD COLUMN     "ip_hash" TEXT;

-- CreateIndex
CREATE INDEX "otp_requests_ip_hash_created_at_idx" ON "otp_requests"("ip_hash", "created_at");

