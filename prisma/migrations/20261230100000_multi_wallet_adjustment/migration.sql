ALTER TYPE "TransactionSource" ADD VALUE 'ADJUSTMENT';

ALTER TABLE "transaction"
    ADD COLUMN "adjustment_batch_id" UUID,
    ADD COLUMN "exclude_from_budget" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "transaction_household_adjustment_batch_deleted_idx"
    ON "transaction"("household_id", "adjustment_batch_id", "deleted_at");
