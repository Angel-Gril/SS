-- Additive membership redeem codes table for duration/tier activation
CREATE TABLE IF NOT EXISTS "membership_redeem_codes" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "tier" TEXT NOT NULL DEFAULT 'PRO',
  "days" INTEGER NOT NULL DEFAULT 30,
  "status" TEXT NOT NULL DEFAULT 'UNUSED',
  "batch_note" TEXT,
  "created_by" TEXT NOT NULL,
  "redeemed_by" TEXT,
  "redeemed_at" TIMESTAMP(3),
  "expires_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "membership_redeem_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "membership_redeem_codes_code_key" ON "membership_redeem_codes"("code");
CREATE INDEX IF NOT EXISTS "membership_redeem_codes_status_created_at_idx" ON "membership_redeem_codes"("status", "created_at");
CREATE INDEX IF NOT EXISTS "membership_redeem_codes_redeemed_by_idx" ON "membership_redeem_codes"("redeemed_by");
