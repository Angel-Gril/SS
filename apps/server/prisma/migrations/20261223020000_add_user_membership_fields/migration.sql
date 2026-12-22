-- Additive lightweight membership fields on users table (non-breaking, default FREE)
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "membership_tier" TEXT NOT NULL DEFAULT 'FREE';
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "membership_expires_at" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "membership_note" TEXT;
