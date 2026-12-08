ALTER TYPE "TransactionSource" ADD VALUE 'IMPORT';

CREATE TYPE "ImportBatchStatus" AS ENUM (
    'PARSING', 'REVIEW', 'CONFIRMED', 'PARTIAL', 'FAILED', 'EXPIRED'
);
CREATE TYPE "ImportDraftRowStatus" AS ENUM (
    'READY', 'NEEDS_REVIEW', 'DUPLICATE_CANDIDATE', 'INVALID',
    'SKIPPED', 'SAVED', 'SAVE_FAILED'
);
CREATE TYPE "ImportDraftRowType" AS ENUM ('MONEY_IN', 'MONEY_OUT', 'TRANSFER');

CREATE TABLE "import_batch" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "file_sha256" VARCHAR(64) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "file_size_bytes" INTEGER NOT NULL,
    "source_format" VARCHAR(16) NOT NULL,
    "status" "ImportBatchStatus" NOT NULL,
    "row_counts" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "checksum_summary" JSONB,
    "storage_key" VARCHAR(512),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "confirmed_at" TIMESTAMPTZ,
    "undone_at" TIMESTAMPTZ,
    CONSTRAINT "import_batch_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "import_batch_household_file_sha256_key"
        UNIQUE ("household_id", "file_sha256"),
    CONSTRAINT "import_batch_file_size_range"
        CHECK ("file_size_bytes" > 0 AND "file_size_bytes" <= 10485760),
    CONSTRAINT "import_batch_sha256_format"
        CHECK ("file_sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "import_batch_source_format"
        CHECK ("source_format" IN ('CSV', 'XLSX', 'PDF_TEXT')),
    CONSTRAINT "import_batch_household_id_fkey"
        FOREIGN KEY ("household_id") REFERENCES "household"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "import_batch_created_by_user_id_fkey"
        FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "import_batch_wallet_id_fkey"
        FOREIGN KEY ("wallet_id") REFERENCES "wallet"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "import_batch_household_status_expires_idx"
    ON "import_batch"("household_id", "status", "expires_at");
CREATE INDEX "import_batch_household_created_at_idx"
    ON "import_batch"("household_id", "created_at" DESC);

ALTER TABLE "transaction"
    ADD COLUMN "import_batch_id" UUID;
ALTER TABLE "transaction"
    ADD CONSTRAINT "transaction_import_batch_id_fkey"
    FOREIGN KEY ("import_batch_id") REFERENCES "import_batch"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX "transaction_household_import_batch_deleted_idx"
    ON "transaction"("household_id", "import_batch_id", "deleted_at");

CREATE TABLE "import_draft_row" (
    "id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "source_ordinal" INTEGER NOT NULL,
    "source_location" JSONB,
    "source_fingerprint" VARCHAR(64),
    "raw_data" JSONB,
    "occurred_at" TIMESTAMPTZ,
    "amount_minor" DECIMAL(18,2),
    "currency_code" CHAR(3) NOT NULL DEFAULT 'IDR',
    "type" "ImportDraftRowType",
    "category" VARCHAR,
    "merchant" VARCHAR(120),
    "source_status" VARCHAR(40),
    "confidence" DECIMAL(4,3),
    "target_wallet_id" UUID,
    "included" BOOLEAN NOT NULL DEFAULT false,
    "review_status" "ImportDraftRowStatus" NOT NULL,
    "review_status_before_save" "ImportDraftRowStatus",
    "duplicate_of_transaction_id" UUID,
    "transaction_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "import_draft_row_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "import_draft_row_batch_ordinal_key"
        UNIQUE ("batch_id", "source_ordinal"),
    CONSTRAINT "import_draft_row_source_ordinal_positive"
        CHECK ("source_ordinal" > 0),
    CONSTRAINT "import_draft_row_amount_positive"
        CHECK ("amount_minor" IS NULL OR "amount_minor" > 0),
    CONSTRAINT "import_draft_row_idr_only"
        CHECK ("currency_code" = 'IDR'),
    CONSTRAINT "import_draft_row_confidence_range"
        CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1)),
    CONSTRAINT "import_draft_row_batch_id_fkey"
        FOREIGN KEY ("batch_id") REFERENCES "import_batch"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "import_draft_row_target_wallet_id_fkey"
        FOREIGN KEY ("target_wallet_id") REFERENCES "wallet"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "import_draft_row_duplicate_transaction_id_fkey"
        FOREIGN KEY ("duplicate_of_transaction_id") REFERENCES "transaction"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "import_draft_row_transaction_id_fkey"
        FOREIGN KEY ("transaction_id") REFERENCES "transaction"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "import_draft_row_batch_status_ordinal_idx"
    ON "import_draft_row"("batch_id", "review_status", "source_ordinal");
CREATE INDEX "import_draft_row_batch_included_ordinal_idx"
    ON "import_draft_row"("batch_id", "included", "source_ordinal");
CREATE INDEX "import_draft_row_batch_fingerprint_idx"
    ON "import_draft_row"("batch_id", "source_fingerprint")
    WHERE "source_fingerprint" IS NOT NULL;
CREATE UNIQUE INDEX "import_draft_row_transaction_id_uq"
    ON "import_draft_row"("transaction_id")
    WHERE "transaction_id" IS NOT NULL;
