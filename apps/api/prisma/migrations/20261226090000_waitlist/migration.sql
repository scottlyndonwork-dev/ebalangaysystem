-- Waitlist site: early bird accounts, profiles, consents, questionnaire and anonymous events.
-- AlterEnum
ALTER TYPE "UserStatus" ADD VALUE 'waitlisted';

-- AlterEnum
ALTER TYPE "AppPlatform" ADD VALUE 'waitlist';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "created_via" TEXT;

-- CreateTable
CREATE TABLE "waitlist_signups" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "UserRole" NOT NULL,
    "number" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "waitlist_signups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "waitlist_profiles" (
    "user_id" UUID NOT NULL,
    "barangay_code" TEXT,
    "outside_city" TEXT,
    "business_name" TEXT,
    "business_type" TEXT,
    "signup_role" "UserRole" NOT NULL,
    "referred_by_id" UUID,
    "source" TEXT,
    "campaign" TEXT,
    "details_completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "waitlist_profiles_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "consents" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "text_version" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "survey_responses" (
    "id" UUID NOT NULL,
    "role" "UserRole" NOT NULL,
    "barangay_code" TEXT,
    "outside_butuan" BOOLEAN NOT NULL DEFAULT false,
    "survey_version" INTEGER NOT NULL,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "order_shown" JSONB NOT NULL DEFAULT '{}',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "survey_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "survey_response_links" (
    "response_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,

    CONSTRAINT "survey_response_links_pkey" PRIMARY KEY ("response_id")
);

-- CreateTable
CREATE TABLE "waitlist_events" (
    "id" UUID NOT NULL,
    "session_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "UserRole",
    "source" TEXT,
    "campaign" TEXT,
    "barangay_code" TEXT,
    "question_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "waitlist_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "waitlist_signups_role_created_at_idx" ON "waitlist_signups"("role", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "waitlist_signups_user_id_role_key" ON "waitlist_signups"("user_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "waitlist_signups_role_number_key" ON "waitlist_signups"("role", "number");

-- CreateIndex
CREATE INDEX "waitlist_profiles_barangay_code_idx" ON "waitlist_profiles"("barangay_code");

-- CreateIndex
CREATE INDEX "waitlist_profiles_referred_by_id_idx" ON "waitlist_profiles"("referred_by_id");

-- CreateIndex
CREATE INDEX "waitlist_profiles_source_idx" ON "waitlist_profiles"("source");

-- CreateIndex
CREATE INDEX "waitlist_profiles_details_completed_at_idx" ON "waitlist_profiles"("details_completed_at");

-- CreateIndex
CREATE INDEX "consents_user_id_purpose_created_at_idx" ON "consents"("user_id", "purpose", "created_at");

-- CreateIndex
CREATE INDEX "consents_purpose_created_at_idx" ON "consents"("purpose", "created_at");

-- CreateIndex
CREATE INDEX "survey_responses_role_completed_at_idx" ON "survey_responses"("role", "completed_at");

-- CreateIndex
CREATE INDEX "survey_responses_barangay_code_idx" ON "survey_responses"("barangay_code");

-- CreateIndex
CREATE INDEX "survey_response_links_user_id_idx" ON "survey_response_links"("user_id");

-- CreateIndex
CREATE INDEX "waitlist_events_name_created_at_idx" ON "waitlist_events"("name", "created_at");

-- CreateIndex
CREATE INDEX "waitlist_events_session_id_idx" ON "waitlist_events"("session_id");

-- CreateIndex
CREATE INDEX "waitlist_events_source_idx" ON "waitlist_events"("source");

-- CreateIndex
CREATE INDEX "waitlist_events_barangay_code_idx" ON "waitlist_events"("barangay_code");

-- AddForeignKey
ALTER TABLE "waitlist_signups" ADD CONSTRAINT "waitlist_signups_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_profiles" ADD CONSTRAINT "waitlist_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_profiles" ADD CONSTRAINT "waitlist_profiles_referred_by_id_fkey" FOREIGN KEY ("referred_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consents" ADD CONSTRAINT "consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "survey_response_links" ADD CONSTRAINT "survey_response_links_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "survey_responses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "survey_response_links" ADD CONSTRAINT "survey_response_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Early bird and founding merchant numbers: one sequence per role, never reused even when a
-- transaction rolls back.
CREATE SEQUENCE waitlist_customer_no_seq AS INTEGER START 1;
CREATE SEQUENCE waitlist_merchant_no_seq AS INTEGER START 1;

ALTER TABLE waitlist_signups ADD CONSTRAINT waitlist_signups_chk CHECK (
  role IN ('customer', 'merchant_owner') AND number > 0
);

ALTER TABLE waitlist_profiles ADD CONSTRAINT waitlist_profiles_chk CHECK (
  signup_role IN ('customer', 'merchant_owner')
  AND NOT (barangay_code IS NOT NULL AND outside_city IS NOT NULL)
  AND (business_type IS NULL OR business_type IN (
    'sari_sari', 'restaurant', 'grocery', 'pharmacy', 'retail', 'hardware', 'home_food',
    'services', 'other'))
);

ALTER TABLE consents ADD CONSTRAINT consents_chk CHECK (
  purpose IN ('terms_privacy', 'marketing', 'research_contact')
);

ALTER TABLE survey_responses ADD CONSTRAINT survey_responses_chk CHECK (
  role IN ('customer', 'merchant_owner') AND survey_version > 0
);

ALTER TABLE waitlist_events ADD CONSTRAINT waitlist_events_chk CHECK (
  name IN ('landing_viewed', 'role_switched', 'number_submitted', 'code_verified',
    'details_completed', 'survey_started', 'question_answered', 'survey_skipped',
    'survey_completed', 'share_tapped')
  AND (role IS NULL OR role IN ('customer', 'merchant_owner'))
);

-- Consents are a record of what was agreed: a change is a new row, never an edit.
CREATE FUNCTION consents_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'consents are append only';
END;
$$;
CREATE TRIGGER consents_no_update BEFORE UPDATE ON consents
  FOR EACH ROW EXECUTE FUNCTION consents_append_only();
