CREATE TABLE "managed_market_links" (
  "id" UUID NOT NULL PRIMARY KEY, "owner_user_id" TEXT NOT NULL, "connection_id" UUID NOT NULL, "platform" TEXT NOT NULL,
  "row_key" TEXT NOT NULL, "product_id" TEXT NOT NULL, "product_revision" INTEGER NOT NULL,
  "variant_key" TEXT, "run_id" UUID NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "market_link_resource_key" UNIQUE ("connection_id","row_key"),
  FOREIGN KEY ("connection_id","owner_user_id","platform") REFERENCES "managed_market_connections"
    ("id","owner_user_id","platform") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("product_id","owner_user_id") REFERENCES "catalog_workspace_products"
    ("id","owner_user_id") ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK ("product_revision" > 0 AND char_length("row_key") BETWEEN 1 AND 255)
);
CREATE INDEX "market_link_product_idx" ON "managed_market_links" ("product_id","owner_user_id");
