CREATE TABLE "managed_market_connections" (
  "id" UUID NOT NULL PRIMARY KEY, "owner_user_id" TEXT NOT NULL, "platform" TEXT NOT NULL,
  "name" TEXT NOT NULL, "scope" TEXT NOT NULL, "identity_key" CHAR(64) NOT NULL, "scope_key" CHAR(64) NOT NULL,
  "sealed_source" TEXT, "credential_revision" INTEGER NOT NULL DEFAULT 1, "revision" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'paused', "automatic" BOOLEAN NOT NULL DEFAULT FALSE,
  "interval_minutes" INTEGER NOT NULL DEFAULT 60, "next_allowed_at" TIMESTAMP(3), "verified_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL,
  FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "market_connection_tenant_key" UNIQUE ("id","owner_user_id","platform"),
  CHECK ("interval_minutes" BETWEEN 15 AND 1440),
  CHECK ("status" IN ('active','paused','revoked')),
  CHECK ("status" = 'active' OR NOT "automatic"),
  CHECK (("status" = 'revoked') = ("sealed_source" IS NULL))
);
CREATE INDEX "market_connection_directory_idx" ON "managed_market_connections" ("owner_user_id","platform","created_at");
CREATE INDEX "market_connection_due_idx" ON "managed_market_connections" ("platform","status","automatic","next_allowed_at");
-- Revoked connections are historical and do not block a new, explicitly imported grant.
CREATE UNIQUE INDEX "market_connection_scope_active" ON "managed_market_connections"
  ("owner_user_id","platform","identity_key","scope_key") WHERE "status" <> 'revoked';

CREATE TABLE "managed_market_runs" (
  "id" UUID NOT NULL PRIMARY KEY, "connection_id" UUID NOT NULL, "owner_user_id" TEXT NOT NULL,
  "platform" TEXT NOT NULL, "request_id" UUID NOT NULL, "revision" INTEGER NOT NULL,
  "credential_revision" INTEGER NOT NULL, "auth_version" INTEGER NOT NULL,
  "trigger" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'pending', "reason" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0, "lease_token" UUID, "lease_until" TIMESTAMP(3),
  "due_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "snapshot" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "finished_at" TIMESTAMP(3),
  FOREIGN KEY ("connection_id","owner_user_id","platform") REFERENCES "managed_market_connections"
    ("id","owner_user_id","platform") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "market_run_request_key" UNIQUE ("connection_id","request_id"),
  CHECK ("trigger" IN ('manual','automatic')),
  CHECK ("status" IN ('pending','running','success','partial','failed','cancelled'))
);
CREATE UNIQUE INDEX "market_run_single_open" ON "managed_market_runs" ("connection_id") WHERE "status" IN ('pending','running');
CREATE INDEX "market_run_dispatch_idx" ON "managed_market_runs" ("platform","status","due_at");
CREATE INDEX "market_run_history_idx" ON "managed_market_runs" ("connection_id","created_at");
CREATE INDEX "market_run_lease_idx" ON "managed_market_runs" ("platform","status","lease_until");

CREATE TABLE "managed_market_audit" (
  "id" UUID NOT NULL PRIMARY KEY, "connection_id" UUID NOT NULL, "owner_user_id" TEXT NOT NULL, "platform" TEXT NOT NULL,
  "operation" TEXT NOT NULL, "revision" INTEGER NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("connection_id","owner_user_id","platform") REFERENCES "managed_market_connections"
    ("id","owner_user_id","platform") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "market_audit_revision_key" UNIQUE ("connection_id","revision")
);
