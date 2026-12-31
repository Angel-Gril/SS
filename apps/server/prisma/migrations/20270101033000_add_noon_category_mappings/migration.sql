CREATE TABLE "noon_category_mappings" (
  "owner_user_id" TEXT NOT NULL,
  "scope_key" CHAR(64) NOT NULL,
  "category" TEXT NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "noon_category_mappings_pkey" PRIMARY KEY ("owner_user_id","scope_key"),
  CONSTRAINT "noon_category_mappings_owner_user_id_fkey"
    FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
