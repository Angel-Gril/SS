-- M63: Persistent costing batch center & L0 verified Ozon-to-supplier mapping library

CREATE TABLE IF NOT EXISTS "costing_batches" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "config" JSONB NOT NULL,
  "total_items" INTEGER NOT NULL DEFAULT 0,
  "processed_items" INTEGER NOT NULL DEFAULT 0,
  "pruned_items" INTEGER NOT NULL DEFAULT 0,
  "matched_items" INTEGER NOT NULL DEFAULT 0,
  "recommend_items" INTEGER NOT NULL DEFAULT 0,
  "review_items" INTEGER NOT NULL DEFAULT 0,
  "reject_items" INTEGER NOT NULL DEFAULT 0,
  "failed_items" INTEGER NOT NULL DEFAULT 0,
  "approved_items" INTEGER NOT NULL DEFAULT 0,
  "imported_items" INTEGER NOT NULL DEFAULT 0,
  "last_error" TEXT,
  "started_at" TIMESTAMP(3),
  "finished_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "costing_batches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "costing_batches_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "costing_batches_user_id_created_at_idx" ON "costing_batches"("user_id", "created_at");
CREATE INDEX IF NOT EXISTS "costing_batches_status_updated_at_idx" ON "costing_batches"("status", "updated_at");
CREATE UNIQUE INDEX IF NOT EXISTS "costing_batches_id_user_id_key" ON "costing_batches"("id", "user_id");

CREATE TABLE IF NOT EXISTS "costing_batch_items" (
  "id" TEXT NOT NULL,
  "batch_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "row_index" INTEGER NOT NULL,
  "ozon_sku" TEXT NOT NULL DEFAULT '',
  "ozon_url" TEXT NOT NULL DEFAULT '',
  "ozon_title" TEXT NOT NULL DEFAULT '',
  "ozon_image" TEXT NOT NULL DEFAULT '',
  "ozon_price_rub" DOUBLE PRECISION,
  "ozon_price_cny" DOUBLE PRECISION,
  "weight_grams" INTEGER,
  "length_mm" INTEGER,
  "width_mm" INTEGER,
  "height_mm" INTEGER,
  "commission_pct" DOUBLE PRECISION,
  "sales_schema" TEXT NOT NULL DEFAULT '',
  "seller_origin" TEXT NOT NULL DEFAULT 'unknown',
  "input_purchase_cost_cny" DOUBLE PRECISION,
  "input_source_url" TEXT NOT NULL DEFAULT '',
  "input_source_platform" TEXT NOT NULL DEFAULT '',
  "input_supplier_title" TEXT NOT NULL DEFAULT '',
  "stage" TEXT NOT NULL DEFAULT 'PENDING',
  "review_status" TEXT NOT NULL DEFAULT 'UNREVIEWED',
  "max_break_even_purchase_cost_cny" DOUBLE PRECISION,
  "max_acceptable_purchase_cost_cny" DOUBLE PRECISION,
  "pruned_reason" TEXT,
  "quote_source" TEXT NOT NULL DEFAULT 'none',
  "candidates" JSONB,
  "selected_candidate_index" INTEGER,
  "selected_source_url" TEXT NOT NULL DEFAULT '',
  "selected_source_platform" TEXT NOT NULL DEFAULT '',
  "selected_supplier_title" TEXT NOT NULL DEFAULT '',
  "selected_purchase_cost_cny" DOUBLE PRECISION,
  "verdict" TEXT NOT NULL DEFAULT 'REJECT',
  "profit_after_vat_cny" DOUBLE PRECISION,
  "margin_after_vat_pct" DOUBLE PRECISION,
  "costing_result" JSONB,
  "error_message" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "costing_batch_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "costing_batch_items_batch_user_fkey" FOREIGN KEY ("batch_id", "user_id") REFERENCES "costing_batches"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "costing_batch_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "costing_batch_items_batch_id_row_index_idx" ON "costing_batch_items"("batch_id", "row_index");
CREATE INDEX IF NOT EXISTS "costing_batch_items_batch_id_stage_idx" ON "costing_batch_items"("batch_id", "stage");
CREATE INDEX IF NOT EXISTS "costing_batch_items_batch_id_review_status_idx" ON "costing_batch_items"("batch_id", "review_status");
CREATE INDEX IF NOT EXISTS "costing_batch_items_batch_id_verdict_idx" ON "costing_batch_items"("batch_id", "verdict");
CREATE INDEX IF NOT EXISTS "costing_batch_items_user_id_ozon_sku_idx" ON "costing_batch_items"("user_id", "ozon_sku");

CREATE TABLE IF NOT EXISTS "verified_source_mappings" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "ozon_sku" TEXT NOT NULL,
  "ozon_title" TEXT NOT NULL DEFAULT '',
  "ozon_image" TEXT NOT NULL DEFAULT '',
  "source_platform" TEXT NOT NULL DEFAULT '1688',
  "source_offer_id" TEXT NOT NULL DEFAULT '',
  "source_url" TEXT NOT NULL DEFAULT '',
  "source_title" TEXT NOT NULL DEFAULT '',
  "source_image" TEXT NOT NULL DEFAULT '',
  "shop_name" TEXT NOT NULL DEFAULT '',
  "confirmed_purchase_cost_cny" DOUBLE PRECISION NOT NULL,
  "note" TEXT,
  "hit_count" INTEGER NOT NULL DEFAULT 0,
  "last_used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "verified_source_mappings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "verified_source_mappings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "verified_source_mappings_user_id_ozon_sku_key" ON "verified_source_mappings"("user_id", "ozon_sku");
CREATE INDEX IF NOT EXISTS "verified_source_mappings_user_id_updated_at_idx" ON "verified_source_mappings"("user_id", "updated_at");
