-- Add cross-user shared lookup index for 24h sanitized Ozon analytics cache
CREATE INDEX IF NOT EXISTS "ozon_analytics_cache_sku_expires_at_idx" ON "ozon_analytics_cache"("sku", "expires_at");
