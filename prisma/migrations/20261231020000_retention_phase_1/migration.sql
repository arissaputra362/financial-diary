CREATE TABLE "quick_template" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "label" VARCHAR(60) NOT NULL,
    "type" "TransactionType" NOT NULL DEFAULT 'MONEY_OUT',
    "amount_minor" DECIMAL(18,2) NOT NULL,
    "category" VARCHAR(40) NOT NULL,
    "wallet_id" UUID NOT NULL,
    "note" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "deleted_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "quick_template_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "quick_template_amount_positive_check" CHECK ("amount_minor" > 0)
);
CREATE INDEX "quick_template_household_id_user_id_deleted_at_sort_order_idx"
    ON "quick_template"("household_id", "user_id", "deleted_at", "sort_order");
ALTER TABLE "quick_template" ADD CONSTRAINT "quick_template_household_id_fkey"
    FOREIGN KEY ("household_id") REFERENCES "household"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "quick_template" ADD CONSTRAINT "quick_template_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "quick_template" ADD CONSTRAINT "quick_template_wallet_id_fkey"
    FOREIGN KEY ("wallet_id") REFERENCES "wallet"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "recurring_bill" (
    "id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "scope" "WalletScope" NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "amount_minor" DECIMAL(18,2) NOT NULL,
    "due_day" INTEGER NOT NULL,
    "category" VARCHAR(40) NOT NULL DEFAULT 'bills',
    "wallet_id" UUID NOT NULL,
    "note" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "recurring_bill_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "recurring_bill_amount_positive_check" CHECK ("amount_minor" > 0),
    CONSTRAINT "recurring_bill_due_day_check" CHECK ("due_day" >= 1 AND "due_day" <= 28)
);
CREATE INDEX "recurring_bill_household_id_scope_deleted_at_due_day_idx"
    ON "recurring_bill"("household_id", "scope", "deleted_at", "due_day");
CREATE INDEX "recurring_bill_created_by_user_id_scope_deleted_at_idx"
    ON "recurring_bill"("created_by_user_id", "scope", "deleted_at");
ALTER TABLE "recurring_bill" ADD CONSTRAINT "recurring_bill_household_id_fkey"
    FOREIGN KEY ("household_id") REFERENCES "household"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recurring_bill" ADD CONSTRAINT "recurring_bill_created_by_user_id_fkey"
    FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recurring_bill" ADD CONSTRAINT "recurring_bill_wallet_id_fkey"
    FOREIGN KEY ("wallet_id") REFERENCES "wallet"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "recurring_bill_payment" (
    "id" UUID NOT NULL,
    "bill_id" UUID NOT NULL,
    "household_id" UUID NOT NULL,
    "period_start" DATE NOT NULL,
    "transaction_id" UUID NOT NULL,
    "paid_by_user_id" UUID NOT NULL,
    "paid_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undone_at" TIMESTAMPTZ,
    CONSTRAINT "recurring_bill_payment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "recurring_bill_payment_household_id_period_start_undone_at_idx"
    ON "recurring_bill_payment"("household_id", "period_start", "undone_at");
CREATE INDEX "recurring_bill_payment_bill_id_period_start_idx"
    ON "recurring_bill_payment"("bill_id", "period_start");
CREATE UNIQUE INDEX "recurring_bill_payment_active_unique"
    ON "recurring_bill_payment"("bill_id", "period_start") WHERE "undone_at" IS NULL;
ALTER TABLE "recurring_bill_payment" ADD CONSTRAINT "recurring_bill_payment_bill_id_fkey"
    FOREIGN KEY ("bill_id") REFERENCES "recurring_bill"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recurring_bill_payment" ADD CONSTRAINT "recurring_bill_payment_household_id_fkey"
    FOREIGN KEY ("household_id") REFERENCES "household"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recurring_bill_payment" ADD CONSTRAINT "recurring_bill_payment_transaction_id_fkey"
    FOREIGN KEY ("transaction_id") REFERENCES "transaction"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "recurring_bill_payment" ADD CONSTRAINT "recurring_bill_payment_paid_by_user_id_fkey"
    FOREIGN KEY ("paid_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
