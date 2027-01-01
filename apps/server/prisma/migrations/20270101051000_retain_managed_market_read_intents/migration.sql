ALTER TABLE "managed_market_audit" ADD COLUMN "settings" JSONB;
ALTER TABLE "managed_market_runs" ADD CONSTRAINT "market_run_connection_key" UNIQUE ("connection_id","id");
CREATE TABLE "managed_market_intents" (
  "connection_id" UUID NOT NULL, "request_id" UUID NOT NULL, "run_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("connection_id","request_id"),
  FOREIGN KEY ("connection_id","run_id") REFERENCES "managed_market_runs"("connection_id","id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "managed_market_intents_run_id_idx" ON "managed_market_intents"("run_id");
INSERT INTO "managed_market_intents" ("connection_id","request_id","run_id","created_at")
SELECT "connection_id","request_id","id","created_at"
FROM "managed_market_runs" WHERE "trigger"='manual';
