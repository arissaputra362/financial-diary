import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/lib/generated/prisma/client";
import type { GmailApiProvider } from "../providers/gmail";
import type { GmailSlipParserProvider } from "../providers/gmail-parser";
import { createGmailRepository } from "../repositories/gmail";
import { createLedgerRepositories } from "../repositories/ledger";
import type { Db } from "../repositories/types";
import {
  cleanupIntegrationFixtures,
  createIntegrationLedgerTransaction,
  createIntegrationPrisma,
  seedIntegrationFixtures,
  type IntegrationFixtures,
} from "../testing/integration-db";
import { IdempotencyService } from "./idempotency";
import { GmailSyncService } from "./gmail-sync";
import type { NotificationService } from "./notifications";
import { TransactionService } from "./transaction";
import { AppError } from "../errors";
import { jakartaDateOnly } from "../jakarta";

const TODAY = jakartaDateOnly();

function extraction() {
  return {
    isFinancialSlip: true,
    type: "MONEY_OUT" as const,
    amountMinor: 45_000.25,
    currencyCode: "IDR",
    occurredAt: TODAY,
    category: "shopping" as const,
    sourceInstitution: "BCA",
    accountLast4: "8821",
    merchant: "Toko Uji",
    confidence: 0.92,
    notes: null,
  };
}

describe("Gmail sync DB integration", () => {
  let prisma: PrismaClient;
  let fixtures: IntegrationFixtures;

  beforeAll(() => {
    prisma = createIntegrationPrisma();
  });

  beforeEach(async () => {
    fixtures = await seedIntegrationFixtures(prisma);
  });

  afterEach(async () => {
    await cleanupIntegrationFixtures(prisma, fixtures);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("preserves fallback wallet settings on reconnect after REAUTH, resets them only after disconnect", async () => {
    const repo = createGmailRepository(prisma as unknown as Db);
    const email = `gmail-${randomUUID()}@gmail.com`;
    const tokenData = {
      accessTokenEnc: "enc-access",
      refreshTokenEnc: "enc-refresh",
      tokenExpiresAt: new Date(Date.now() + 3_600_000),
      status: "ACTIVE" as const,
    };
    const first = await repo.upsertConnection(fixtures.householdId, fixtures.userId, {
      gmailEmail: email,
      ...tokenData,
      status: "REAUTH_REQUIRED",
    });
    await repo.updateConnection(first.id, {
      fallbackWalletId: fixtures.walletId,
      useFallbackWallet: true,
    });

    const reconnected = await repo.upsertConnection(fixtures.householdId, fixtures.userId, {
      gmailEmail: email,
      ...tokenData,
    });
    expect(reconnected).toMatchObject({
      status: "ACTIVE",
      fallbackWalletId: fixtures.walletId,
      useFallbackWallet: true,
    });

    await repo.updateConnection(first.id, { status: "DISCONNECTED" });
    const fresh = await repo.upsertConnection(fixtures.householdId, fixtures.userId, {
      gmailEmail: email,
      ...tokenData,
    });
    expect(fresh).toMatchObject({
      status: "ACTIVE",
      fallbackWalletId: null,
      useFallbackWallet: false,
    });
  });

  it("keeps the Gmail email unique among active connections in one household", async () => {
    const repo = createGmailRepository(prisma as unknown as Db);
    const email = `shared-${randomUUID()}@gmail.com`;
    const secondUserId = randomUUID();
    await prisma.user.create({
      data: {
        id: secondUserId,
        email: `second-${randomUUID()}@test.local`,
        passwordHash: "not-a-real-hash",
        displayName: "Second Member",
      },
    });
    try {
      await repo.upsertConnection(fixtures.householdId, fixtures.userId, {
        gmailEmail: email,
        accessTokenEnc: "enc-a",
        refreshTokenEnc: "enc-r",
        tokenExpiresAt: new Date(Date.now() + 3_600_000),
      });
      await expect(
        repo.upsertConnection(fixtures.householdId, secondUserId, {
          gmailEmail: email,
          accessTokenEnc: "enc-a2",
          refreshTokenEnc: "enc-r2",
          tokenExpiresAt: new Date(Date.now() + 3_600_000),
        }),
      ).rejects.toMatchObject({ code: "P2002" });
    } finally {
      await prisma.user.deleteMany({ where: { id: secondUserId } });
    }
  });

  it("confirms a manual TRANSFER into two paired GMAIL legs atomically", async () => {
    const repo = createGmailRepository(prisma as unknown as Db);
    const targetWallet = await prisma.wallet.create({
      data: {
        householdId: fixtures.householdId,
        createdByUserId: fixtures.userId,
        scope: "SHARING",
        name: "Dompet Tujuan",
        openingBalanceMinor: 0,
      },
    });
    const connection = await repo.upsertConnection(
      fixtures.householdId,
      fixtures.userId,
      {
        gmailEmail: `transfer-${randomUUID()}@gmail.com`,
        accessTokenEnc: "enc-a",
        refreshTokenEnc: "enc-r",
        tokenExpiresAt: new Date(Date.now() + 3_600_000),
      },
    );
    const item = await repo.createSyncItem({
      connectionId: connection.id,
      householdId: fixtures.householdId,
      userId: fixtures.userId,
      gmailMessageId: `msg-transfer-${randomUUID()}`,
      gmailThreadId: null,
      receivedAt: new Date(),
      sender: "BCA <bca@bca.co.id>",
      subject: "Bukti Transfer BCA",
      status: "NEEDS_REVIEW",
      extractedJson: extraction(),
      detectedInstitutionKey: "bca",
      detectedAccountLast4: "8821",
      resolvedWalletId: fixtures.walletId,
      routingReason: "AUTO_MATCH_UNIQUE",
      confidence: 0.92,
      sourceFingerprint: null,
      transactionId: null,
      duplicateOfTransactionId: null,
      errorCode: null,
    });
    const ledgerRepos = createLedgerRepositories(prisma as unknown as Db);
    const ledgerTransaction = createIntegrationLedgerTransaction(prisma);
    const transactions = new TransactionService(
      ledgerRepos,
      ledgerTransaction,
      new IdempotencyService(ledgerTransaction),
    );
    const service = new GmailSyncService(
      repo,
      transactions,
      {} as NotificationService,
      {} as GmailApiProvider,
      {} as GmailSlipParserProvider,
    );

    const result = await service.confirmItem(
      { userId: fixtures.userId, householdId: fixtures.householdId },
      item.id,
      {
        type: "TRANSFER",
        amountMinor: 125_000,
        occurredAt: TODAY,
        fromWalletId: fixtures.walletId,
        toWalletId: targetWallet.id,
      },
    );
    expect(result.status).toBe(201);
    const rows = await prisma.transaction.findMany({
      where: { householdId: fixtures.householdId },
      orderBy: { type: "asc" },
    });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.source === "GMAIL")).toBe(true);
    expect(rows[0]?.transferGroupId).toBeTruthy();
    expect(rows[0]?.transferGroupId).toBe(rows[1]?.transferGroupId);
    expect(rows.map((row) => row.type).sort()).toEqual(["MONEY_IN", "MONEY_OUT"]);
    const storedItem = await prisma.gmailSyncItem.findUniqueOrThrow({ where: { id: item.id } });
    expect(storedItem.status).toBe("CONFIRMED");
    expect(storedItem.transactionId).toBe(rows.find((row) => row.type === "MONEY_OUT")?.id);
  });

  it("confirms a Gmail item once under concurrent requests with NUMERIC precision and no notes", async () => {
    const repo = createGmailRepository(prisma as unknown as Db);
    const connection = await repo.upsertConnection(
      fixtures.householdId,
      fixtures.userId,
      {
        gmailEmail: `confirm-${randomUUID()}@gmail.com`,
        accessTokenEnc: "enc-a",
        refreshTokenEnc: "enc-r",
        tokenExpiresAt: new Date(Date.now() + 3_600_000),
      },
    );
    const item = await repo.createSyncItem({
      connectionId: connection.id,
      householdId: fixtures.householdId,
      userId: fixtures.userId,
      gmailMessageId: `msg-${randomUUID()}`,
      gmailThreadId: null,
      receivedAt: new Date(),
      sender: "BCA <bca@bca.co.id>",
      subject: "Bukti Transfer BCA",
      status: "NEEDS_REVIEW",
      extractedJson: extraction(),
      detectedInstitutionKey: "bca",
      detectedAccountLast4: "8821",
      resolvedWalletId: fixtures.walletId,
      routingReason: "AUTO_MATCH_UNIQUE",
      confidence: 0.92,
      sourceFingerprint: null,
      transactionId: null,
      duplicateOfTransactionId: null,
      errorCode: null,
    });

    const ledgerRepos = createLedgerRepositories(prisma as unknown as Db);
    const ledgerTransaction = createIntegrationLedgerTransaction(prisma);
    const transactions = new TransactionService(
      ledgerRepos,
      ledgerTransaction,
      new IdempotencyService(ledgerTransaction),
    );
    const service = new GmailSyncService(
      repo,
      transactions,
      {} as NotificationService,
      {} as GmailApiProvider,
      {} as GmailSlipParserProvider,
    );
    const actor = { userId: fixtures.userId, householdId: fixtures.householdId };
    const input = {
      type: "MONEY_OUT" as const,
      amountMinor: 45_000.25,
      category: "shopping" as const,
      occurredAt: TODAY,
      merchant: "Toko Uji",
      walletId: fixtures.walletId,
      rememberWalletRule: false,
    };

    const outcomes = await Promise.allSettled([
      service.confirmItem(actor, item.id, input),
      service.confirmItem(actor, item.id, input),
    ]);

    expect(outcomes.some((outcome) => outcome.status === "fulfilled")).toBe(true);
    for (const outcome of outcomes) {
      if (outcome.status === "rejected") {
        expect(outcome.reason).toBeInstanceOf(AppError);
        expect((outcome.reason as AppError).code).toBe("IDEMPOTENCY_CONFLICT");
      }
    }
    const rows = await prisma.transaction.findMany({
      where: { householdId: fixtures.householdId },
    });
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]?.amountMinor)).toBe(45_000.25);
    expect(rows[0]?.source).toBe("GMAIL");
    expect(rows[0]?.note).toBeNull();
    const storedItem = await prisma.gmailSyncItem.findUniqueOrThrow({ where: { id: item.id } });
    expect(storedItem.status).toBe("CONFIRMED");
    expect(storedItem.transactionId).toBe(rows[0]?.id);
  });
});
