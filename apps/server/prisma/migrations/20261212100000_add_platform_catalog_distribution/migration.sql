-- CreateTable
CREATE TABLE "platform_catalog_items" (
    "id" TEXT NOT NULL,
    "sku_code" TEXT NOT NULL,
    "title_zh" TEXT NOT NULL,
    "title_ru" TEXT NOT NULL,
    "description_ru" TEXT,
    "category_label" TEXT NOT NULL DEFAULT '精选货盘',
    "images" JSONB NOT NULL DEFAULT '[]',
    "supply_price_cny" DECIMAL(12,2) NOT NULL,
    "suggested_price_cny" DECIMAL(12,2) NOT NULL,
    "stock_available" INTEGER NOT NULL DEFAULT 999,
    "dispatch_warehouse" TEXT,
    "ozon_category_id" INTEGER NOT NULL,
    "ozon_type_id" INTEGER NOT NULL,
    "ozon_attributes" JSONB NOT NULL DEFAULT '[]',
    "weight_g" INTEGER NOT NULL DEFAULT 300,
    "width_mm" INTEGER NOT NULL DEFAULT 180,
    "height_mm" INTEGER NOT NULL DEFAULT 60,
    "depth_mm" INTEGER NOT NULL DEFAULT 240,
    "tags" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'active',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "published_count" INTEGER NOT NULL DEFAULT 0,
    "source_supply_id" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_catalog_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog_distribution_listings" (
    "id" TEXT NOT NULL,
    "catalog_item_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "offer_id" TEXT NOT NULL,
    "ozon_product_id" TEXT,
    "ozon_task_id" TEXT,
    "locked_supply_price_cny" DECIMAL(12,2) NOT NULL,
    "sell_price_cny" DECIMAL(12,2) NOT NULL,
    "markup_pct" DECIMAL(8,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "catalog_distribution_listings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_catalog_items_sku_code_key" ON "platform_catalog_items"("sku_code");

-- CreateIndex
CREATE INDEX "platform_catalog_items_status_sort_order_created_at_idx" ON "platform_catalog_items"("status", "sort_order", "created_at");

-- CreateIndex
CREATE INDEX "platform_catalog_items_category_label_status_idx" ON "platform_catalog_items"("category_label", "status");

-- CreateIndex
CREATE UNIQUE INDEX "catalog_distribution_listings_shop_id_offer_id_key" ON "catalog_distribution_listings"("shop_id", "offer_id");

-- CreateIndex
CREATE INDEX "catalog_distribution_listings_user_id_created_at_idx" ON "catalog_distribution_listings"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "catalog_distribution_listings_catalog_item_id_idx" ON "catalog_distribution_listings"("catalog_item_id");

-- CreateIndex
CREATE INDEX "catalog_distribution_listings_shop_id_catalog_item_id_idx" ON "catalog_distribution_listings"("shop_id", "catalog_item_id");

-- AddForeignKey
ALTER TABLE "catalog_distribution_listings" ADD CONSTRAINT "catalog_distribution_listings_catalog_item_id_fkey" FOREIGN KEY ("catalog_item_id") REFERENCES "platform_catalog_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
