CREATE TABLE "noon_listing_drafts" (
  "id" TEXT NOT NULL,
  "owner_user_id" TEXT NOT NULL,
  "catalog_product_id" TEXT NOT NULL,
  "source_revision" INTEGER NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "input" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "noon_listing_drafts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "noon_listing_drafts_catalog_product_id_owner_user_id_fkey"
    FOREIGN KEY ("catalog_product_id","owner_user_id")
    REFERENCES "catalog_workspace_products"("id","owner_user_id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "noon_listing_drafts_owner_user_id_id_idx" ON "noon_listing_drafts"("owner_user_id", "id");
CREATE INDEX "noon_listing_drafts_catalog_product_id_owner_user_id_idx" ON "noon_listing_drafts"("catalog_product_id", "owner_user_id");
