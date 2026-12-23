-- Migrate Order uniqueness from (shop_id, platform_order_id) to (shop_id, posting_number)
-- so Ozon split-posting orders (one order_id -> multiple posting_numbers) persist natively without overwrite.
-- Fail fast if any legacy NULL/blank posting_number or duplicate (shop_id, posting_number) exists
-- instead of silently mutating or forging platform posting identifiers.

DO $$
DECLARE
  missing_count integer;
  dup_count integer;
BEGIN
  SELECT COUNT(*) INTO missing_count
  FROM "orders"
  WHERE "posting_number" IS NULL OR btrim("posting_number") = '';

  IF missing_count > 0 THEN
    RAISE EXCEPTION 'Cannot migrate orders unique key: % rows have NULL or blank posting_number. Backfill real posting numbers before running this migration.', missing_count;
  END IF;

  SELECT COUNT(*) INTO dup_count
  FROM (
    SELECT "shop_id", "posting_number"
    FROM "orders"
    GROUP BY "shop_id", "posting_number"
    HAVING COUNT(*) > 1
  ) duplicates;

  IF dup_count > 0 THEN
    RAISE EXCEPTION 'Cannot migrate orders unique key: % duplicate (shop_id, posting_number) groups found. Reconcile duplicates before running this migration.', dup_count;
  END IF;
END $$;

ALTER TABLE "orders" ALTER COLUMN "posting_number" SET NOT NULL;

DROP INDEX IF EXISTS "orders_shop_id_platform_order_id_key";
CREATE UNIQUE INDEX "orders_shop_id_posting_number_key" ON "orders"("shop_id", "posting_number");
CREATE INDEX IF NOT EXISTS "orders_shop_id_platform_order_id_idx" ON "orders"("shop_id", "platform_order_id");
