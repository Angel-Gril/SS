CREATE TABLE "catalog_workspace_products" (
  "id" TEXT NOT NULL,
  "owner_user_id" TEXT NOT NULL,
  "origin_key" TEXT,
  "origin_type" TEXT NOT NULL,
  "origin_label" TEXT,
  "origin_revision" TIMESTAMP(3),
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "brand" TEXT NOT NULL DEFAULT '',
  "internal_sku" TEXT NOT NULL DEFAULT '',
  "package_length_mm" DOUBLE PRECISION,
  "package_width_mm" DOUBLE PRECISION,
  "package_height_mm" DOUBLE PRECISION,
  "package_weight_g" DOUBLE PRECISION,
  "hint_data" JSONB NOT NULL DEFAULT '{}',
  "revision" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "catalog_workspace_products_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "catalog_workspace_products_owner_user_id_fkey"
    FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "catalog_workspace_origin_type_check" CHECK ("origin_type" IN ('manual','capture','shop'))
);
CREATE UNIQUE INDEX "catalog_workspace_products_id_owner_user_id_key" ON "catalog_workspace_products"("id", "owner_user_id");
CREATE UNIQUE INDEX "catalog_workspace_products_owner_user_id_origin_key_key" ON "catalog_workspace_products"("owner_user_id", "origin_key");
CREATE INDEX "catalog_workspace_products_owner_user_id_id_idx" ON "catalog_workspace_products"("owner_user_id", "id");
