ALTER TYPE "TransactionSource" ADD VALUE 'GMAIL';

CREATE TYPE "GmailConnectionStatus" AS ENUM (
    'ACTIVE', 'PAUSED', 'REAUTH_REQUIRED', 'DISCONNECTED'
);
CREATE TYPE "GmailSyncItemStatus" AS ENUM (
    'AUTO_SAVED', 'NEEDS_REVIEW', 'CONFIRMED', 'SKIPPED', 'DUPLICATE', 'FAILED'
);

CREATE TABLE "gmail_connection" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "gmail_email" VARCHAR(255) NOT NULL,
    "access_token_enc" TEXT NOT NULL,
    "refresh_token_enc" TEXT NOT NULL,
    "token_expires_at" TIMESTAMPTZ NOT NULL,
    "status" "GmailConnectionStatus" NOT NULL DEFAULT 'ACTIVE',
    "fallback_wallet_id" UUID,
    "use_fallback_wallet" BOOLEAN NOT NULL DEFAULT false,
    "auto_save_enabled" BOOLEAN NOT NULL DEFAULT true,
    "auto_save_min_confidence" DECIMAL(4,3) NOT NULL DEFAULT 0.850,
    "last_history_id" VARCHAR(64),
    "watch_expiration" TIMESTAMPTZ,
    "last_synced_at" TIMESTAMPTZ,
    "last_error_code" VARCHAR(64),
    "reauth_notified_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "gmail_connection_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "gmail_connection_user_id_gmail_email_key" UNIQUE ("user_id", "gmail_email"),
    CONSTRAINT "gmail_connection_auto_save_min_confidence_range"
        CHECK ("auto_save_min_confidence" >= 0 AND "auto_save_min_confidence" <= 1),
    CONSTRAINT "gmail_connection_household_id_fkey"
        FOREIGN KEY ("household_id") REFERENCES "household"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "gmail_connection_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "user"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "gmail_connection_fallback_wallet_id_fkey"
        FOREIGN KEY ("fallback_wallet_id") REFERENCES "wallet"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "gmail_connection_gmail_email_status_idx"
    ON "gmail_connection"("gmail_email", "status");
CREATE INDEX "gmail_connection_status_watch_expiration_idx"
    ON "gmail_connection"("status", "watch_expiration");
CREATE UNIQUE INDEX "gmail_connection_household_active_email_uidx"
    ON "gmail_connection"("household_id", "gmail_email")
    WHERE "status" <> 'DISCONNECTED';

CREATE TABLE "gmail_wallet_rule" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "institution_key" VARCHAR(80) NOT NULL,
    "sender_domain" VARCHAR(120),
    "account_last4" VARCHAR(4),
    "target_wallet_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "gmail_wallet_rule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "gmail_wallet_rule_account_last4_format"
        CHECK ("account_last4" IS NULL OR "account_last4" ~ '^[0-9]{4}$'),
    CONSTRAINT "gmail_wallet_rule_household_id_fkey"
        FOREIGN KEY ("household_id") REFERENCES "household"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "gmail_wallet_rule_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "user"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "gmail_wallet_rule_target_wallet_id_fkey"
        FOREIGN KEY ("target_wallet_id") REFERENCES "wallet"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "gmail_wallet_rule_household_id_user_id_institution_key_idx"
    ON "gmail_wallet_rule"("household_id", "user_id", "institution_key");
CREATE UNIQUE INDEX "gmail_wallet_rule_user_match_uidx"
    ON "gmail_wallet_rule"("user_id", "institution_key", COALESCE("account_last4", ''));

CREATE TABLE "gmail_sync_item" (
    "id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "gmail_message_id" VARCHAR(128) NOT NULL,
    "gmail_thread_id" VARCHAR(128),
    "received_at" TIMESTAMPTZ NOT NULL,
    "sender" VARCHAR(255) NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "status" "GmailSyncItemStatus" NOT NULL,
    "extracted_json" JSONB,
    "detected_institution_key" VARCHAR(80),
    "detected_account_last4" VARCHAR(4),
    "resolved_wallet_id" UUID,
    "routing_reason" VARCHAR(40),
    "confidence" DECIMAL(4,3),
    "source_fingerprint" VARCHAR(64),
    "transaction_id" UUID,
    "duplicate_of_transaction_id" UUID,
    "error_code" VARCHAR(64),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "gmail_sync_item_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "gmail_sync_item_connection_id_gmail_message_id_key"
        UNIQUE ("connection_id", "gmail_message_id"),
    CONSTRAINT "gmail_sync_item_confidence_range"
        CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1)),
    CONSTRAINT "gmail_sync_item_account_last4_format"
        CHECK ("detected_account_last4" IS NULL OR "detected_account_last4" ~ '^[0-9]{4}$'),
    CONSTRAINT "gmail_sync_item_connection_id_fkey"
        FOREIGN KEY ("connection_id") REFERENCES "gmail_connection"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "gmail_sync_item_household_id_fkey"
        FOREIGN KEY ("household_id") REFERENCES "household"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "gmail_sync_item_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "user"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "gmail_sync_item_resolved_wallet_id_fkey"
        FOREIGN KEY ("resolved_wallet_id") REFERENCES "wallet"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "gmail_sync_item_transaction_id_fkey"
        FOREIGN KEY ("transaction_id") REFERENCES "transaction"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "gmail_sync_item_duplicate_of_transaction_id_fkey"
        FOREIGN KEY ("duplicate_of_transaction_id") REFERENCES "transaction"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "gmail_sync_item_household_id_user_id_status_received_at_idx"
    ON "gmail_sync_item"("household_id", "user_id", "status", "received_at" DESC);
CREATE INDEX "gmail_sync_item_created_at_idx"
    ON "gmail_sync_item"("created_at");

CREATE TABLE "push_subscription" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" VARCHAR(255) NOT NULL,
    "auth" VARCHAR(255) NOT NULL,
    "user_agent" VARCHAR(255),
    "notify_gmail_auto_saved" BOOLEAN NOT NULL DEFAULT true,
    "notify_gmail_needs_review" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,
    CONSTRAINT "push_subscription_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "push_subscription_endpoint_key" UNIQUE ("endpoint"),
    CONSTRAINT "push_subscription_household_id_fkey"
        FOREIGN KEY ("household_id") REFERENCES "household"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "push_subscription_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "user"("id")
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "push_subscription_household_id_user_id_revoked_at_idx"
    ON "push_subscription"("household_id", "user_id", "revoked_at");
