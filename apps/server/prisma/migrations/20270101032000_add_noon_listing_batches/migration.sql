CREATE TABLE "noon_listing_batches" (
  "owner_user_id" TEXT NOT NULL,
  "operation_id" UUID NOT NULL,
  "request" JSONB NOT NULL,
  "draft_ids" TEXT[] NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "noon_listing_batches_pkey" PRIMARY KEY ("owner_user_id","operation_id"),
  CONSTRAINT "noon_listing_batches_owner_user_id_fkey"
    FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "noon_listing_batches_owner_user_id_created_at_operation_id_idx"
  ON "noon_listing_batches"("owner_user_id", "created_at", "operation_id");
