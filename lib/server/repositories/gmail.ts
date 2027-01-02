import type { Db } from "./types";
import type { GmailConnectionStatus, GmailSyncItemStatus } from "@/lib/generated/prisma/enums";
import type { TransactionRecord } from "./ledger";

export type GmailConnectionRecord = {
  id: string;
  householdId: string;
  userId: string;
  gmailEmail: string;
  accessTokenEnc: string;
  refreshTokenEnc: string;
  tokenExpiresAt: Date;
  status: GmailConnectionStatus;
  fallbackWalletId: string | null;
  useFallbackWallet: boolean;
  autoSaveEnabled: boolean;
  autoSaveMinConfidence: number;
  lastHistoryId: string | null;
  watchExpiration: Date | null;
  lastSyncedAt: Date | null;
  lastErrorCode: string | null;
  reauthNotifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type GmailWalletRuleRecord = {
  id: string;
  householdId: string;
  userId: string;
  institutionKey: string;
  senderDomain: string | null;
  accountLast4: string | null;
  targetWalletId: string;
  targetWalletName: string | null;
  targetWalletScope: "PERSONAL" | "SHARING" | null;
  targetWalletArchivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type GmailSyncItemRecord = {
  id: string;
  connectionId: string;
  householdId: string;
  userId: string;
  gmailMessageId: string;
  gmailThreadId: string | null;
  receivedAt: Date;
  sender: string;
  subject: string;
  status: GmailSyncItemStatus;
  extractedJson: unknown;
  detectedInstitutionKey: string | null;
  detectedAccountLast4: string | null;
  resolvedWalletId: string | null;
  routingReason: string | null;
  confidence: number | null;
  sourceFingerprint: string | null;
  transactionId: string | null;
  duplicateOfTransactionId: string | null;
  errorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type GmailRoutingWallet = {
  id: string;
  name: string;
  scope: "PERSONAL" | "SHARING";
  createdByUserId: string;
  archivedAt: Date | null;
  institutionNames: string[];
};

export interface GmailRepository {
  listConnectionsByUser(householdId: string, userId: string): Promise<GmailConnectionRecord[]>;
  findConnectionById(
    householdId: string,
    userId: string,
    connectionId: string,
  ): Promise<GmailConnectionRecord | null>;
  findConnectionByUserEmail(
    householdId: string,
    userId: string,
    gmailEmail: string,
  ): Promise<GmailConnectionRecord | null>;
  findActiveConnectionByHouseholdEmail(
    householdId: string,
    gmailEmail: string,
  ): Promise<GmailConnectionRecord | null>;
  findActiveConnectionsByEmail(gmailEmail: string): Promise<GmailConnectionRecord[]>;
  listActiveConnections(): Promise<GmailConnectionRecord[]>;
  listExpiringWatches(beforeDate: Date): Promise<GmailConnectionRecord[]>;
  isApprovedMember(householdId: string, userId: string): Promise<boolean>;
  upsertConnection(
    householdId: string,
    userId: string,
    data: {
      gmailEmail: string;
      accessTokenEnc: string;
      refreshTokenEnc: string;
      tokenExpiresAt: Date;
      status?: GmailConnectionStatus;
      lastHistoryId?: string | null;
      watchExpiration?: Date | null;
      lastErrorCode?: string | null;
      reauthNotifiedAt?: Date | null;
    },
  ): Promise<GmailConnectionRecord>;
  updateConnection(
    id: string,
    data: Partial<{
      accessTokenEnc: string;
      refreshTokenEnc: string;
      tokenExpiresAt: Date;
      status: GmailConnectionStatus;
      fallbackWalletId: string | null;
      useFallbackWallet: boolean;
      autoSaveEnabled: boolean;
      autoSaveMinConfidence: number;
      lastHistoryId: string | null;
      watchExpiration: Date | null;
      lastSyncedAt: Date | null;
      lastErrorCode: string | null;
      reauthNotifiedAt: Date | null;
    }>,
  ): Promise<GmailConnectionRecord>;
  listWalletRulesByUser(householdId: string, userId: string): Promise<GmailWalletRuleRecord[]>;
  upsertWalletRule(
    householdId: string,
    userId: string,
    data: {
      institutionKey: string;
      senderDomain: string | null;
      accountLast4: string | null;
      targetWalletId: string;
    },
  ): Promise<GmailWalletRuleRecord>;
  deleteWalletRule(householdId: string, userId: string, ruleId: string): Promise<boolean>;
  listRoutingWallets(householdId: string, userId: string): Promise<GmailRoutingWallet[]>;
  findAccessibleWallet(
    householdId: string,
    userId: string,
    walletId: string,
  ): Promise<GmailRoutingWallet | null>;
  findSyncItemByMessageId(
    connectionId: string,
    gmailMessageId: string,
  ): Promise<GmailSyncItemRecord | null>;
  createSyncItem(data: {
    connectionId: string;
    householdId: string;
    userId: string;
    gmailMessageId: string;
    gmailThreadId: string | null;
    receivedAt: Date;
    sender: string;
    subject: string;
    status: GmailSyncItemStatus;
    extractedJson: unknown;
    detectedInstitutionKey: string | null;
    detectedAccountLast4: string | null;
    resolvedWalletId: string | null;
    routingReason: string | null;
    confidence: number | null;
    sourceFingerprint: string | null;
    transactionId: string | null;
    duplicateOfTransactionId: string | null;
    errorCode: string | null;
  }): Promise<GmailSyncItemRecord>;
  listSyncItemsByUser(
    householdId: string,
    userId: string,
    filter: { status?: GmailSyncItemStatus; limit: number },
  ): Promise<GmailSyncItemRecord[]>;
  findSyncItemById(
    householdId: string,
    userId: string,
    itemId: string,
  ): Promise<GmailSyncItemRecord | null>;
  updateSyncItem(
    householdId: string,
    userId: string,
    itemId: string,
    data: Partial<{
      sender: string;
      subject: string;
      status: GmailSyncItemStatus;
      extractedJson: unknown;
      detectedInstitutionKey: string | null;
      detectedAccountLast4: string | null;
      resolvedWalletId: string | null;
      routingReason: string | null;
      confidence: number | null;
      sourceFingerprint: string | null;
      transactionId: string | null;
      duplicateOfTransactionId: string | null;
      errorCode: string | null;
    }>,
  ): Promise<GmailSyncItemRecord | null>;
  countPendingReview(householdId: string, userId: string): Promise<number>;
  findDuplicateTransaction(
    householdId: string,
    walletId: string,
    query: { amountMinor: number; type: "MONEY_IN" | "MONEY_OUT"; from: Date; to: Date },
  ): Promise<{ id: string } | null>;
  findTransactionById(householdId: string, transactionId: string): Promise<TransactionRecord | null>;
  purgeOldSyncItems(beforeDate: Date): Promise<number>;
}

const RULE_INCLUDE = {
  targetWallet: { select: { name: true, scope: true, archivedAt: true } },
} as const;

function numberizeConnection<T extends { autoSaveMinConfidence: unknown }>(
  row: T,
): Omit<T, "autoSaveMinConfidence"> & { autoSaveMinConfidence: number } {
  return { ...row, autoSaveMinConfidence: Number(row.autoSaveMinConfidence) };
}

function numberizeItem<T extends { confidence: unknown }>(
  row: T,
): Omit<T, "confidence"> & { confidence: number | null } {
  return { ...row, confidence: row.confidence === null ? null : Number(row.confidence) };
}

export function createGmailRepository(db: Db): GmailRepository {
  const toRule = (row: {
    id: string;
    householdId: string;
    userId: string;
    institutionKey: string;
    senderDomain: string | null;
    accountLast4: string | null;
    targetWalletId: string;
    createdAt: Date;
    updatedAt: Date;
    targetWallet: { name: string; scope: "PERSONAL" | "SHARING"; archivedAt: Date | null } | null;
  }): GmailWalletRuleRecord => ({
    id: row.id,
    householdId: row.householdId,
    userId: row.userId,
    institutionKey: row.institutionKey,
    senderDomain: row.senderDomain,
    accountLast4: row.accountLast4,
    targetWalletId: row.targetWalletId,
    targetWalletName: row.targetWallet?.name ?? null,
    targetWalletScope: row.targetWallet?.scope ?? null,
    targetWalletArchivedAt: row.targetWallet?.archivedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });

  return {
    async listConnectionsByUser(householdId, userId) {
      const rows = await db.gmailConnection.findMany({
        where: { householdId, userId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      return rows.map(numberizeConnection);
    },
    async findConnectionById(householdId, userId, connectionId) {
      const row = await db.gmailConnection.findFirst({
        where: { id: connectionId, householdId, userId },
      });
      return row ? numberizeConnection(row) : null;
    },
    async findConnectionByUserEmail(householdId, userId, gmailEmail) {
      const row = await db.gmailConnection.findFirst({
        where: { householdId, userId, gmailEmail },
      });
      return row ? numberizeConnection(row) : null;
    },
    async findActiveConnectionByHouseholdEmail(householdId, gmailEmail) {
      const row = await db.gmailConnection.findFirst({
        where: { householdId, gmailEmail, status: { not: "DISCONNECTED" } },
      });
      return row ? numberizeConnection(row) : null;
    },
    async findActiveConnectionsByEmail(gmailEmail) {
      const rows = await db.gmailConnection.findMany({
        where: { gmailEmail, status: "ACTIVE" },
      });
      return rows.map(numberizeConnection);
    },
    async listActiveConnections() {
      const rows = await db.gmailConnection.findMany({
        where: { status: "ACTIVE" },
        orderBy: [{ createdAt: "asc" }],
      });
      return rows.map(numberizeConnection);
    },
    async listExpiringWatches(beforeDate) {
      const rows = await db.gmailConnection.findMany({
        where: {
          status: "ACTIVE",
          OR: [{ watchExpiration: null }, { watchExpiration: { lt: beforeDate } }],
        },
        orderBy: [{ createdAt: "asc" }],
      });
      return rows.map(numberizeConnection);
    },
    async isApprovedMember(householdId, userId) {
      const count = await db.membership.count({
        where: { householdId, userId, status: "APPROVED" },
      });
      return count > 0;
    },
    async upsertConnection(householdId, userId, data) {
      const existing = await db.gmailConnection.findUnique({
        where: { userId_gmailEmail: { userId, gmailEmail: data.gmailEmail } },
      });
      if (existing) {
        const resetSettings =
          existing.householdId !== householdId || existing.status === "DISCONNECTED";
        const row = await db.gmailConnection.update({
          where: { id: existing.id },
          data: {
            householdId,
            accessTokenEnc: data.accessTokenEnc,
            refreshTokenEnc: data.refreshTokenEnc,
            tokenExpiresAt: data.tokenExpiresAt,
            status: data.status ?? "ACTIVE",
            lastHistoryId: data.lastHistoryId ?? null,
            watchExpiration: data.watchExpiration ?? null,
            lastErrorCode: data.lastErrorCode ?? null,
            reauthNotifiedAt: data.reauthNotifiedAt ?? null,
            ...(resetSettings
              ? { fallbackWalletId: null, useFallbackWallet: false }
              : {}),
          },
        });
        return numberizeConnection(row);
      }
      const row = await db.gmailConnection.create({
        data: {
          householdId,
          userId,
          gmailEmail: data.gmailEmail,
          accessTokenEnc: data.accessTokenEnc,
          refreshTokenEnc: data.refreshTokenEnc,
          tokenExpiresAt: data.tokenExpiresAt,
          status: data.status ?? "ACTIVE",
          lastHistoryId: data.lastHistoryId ?? null,
          watchExpiration: data.watchExpiration ?? null,
          lastErrorCode: data.lastErrorCode ?? null,
          reauthNotifiedAt: data.reauthNotifiedAt ?? null,
        },
      });
      return numberizeConnection(row);
    },
    async updateConnection(id, data) {
      const row = await db.gmailConnection.update({ where: { id }, data });
      return numberizeConnection(row);
    },
    async listWalletRulesByUser(householdId, userId) {
      const rows = await db.gmailWalletRule.findMany({
        where: { householdId, userId },
        include: RULE_INCLUDE,
        orderBy: [{ institutionKey: "asc" }, { accountLast4: "asc" }],
      });
      return rows.map(toRule);
    },
    async upsertWalletRule(householdId, userId, data) {
      const existing = await db.gmailWalletRule.findFirst({
        where: {
          userId,
          institutionKey: data.institutionKey,
          accountLast4: data.accountLast4,
        },
      });
      if (existing) {
        const row = await db.gmailWalletRule.update({
          where: { id: existing.id },
          data: {
            householdId,
            senderDomain: data.senderDomain,
            targetWalletId: data.targetWalletId,
          },
          include: RULE_INCLUDE,
        });
        return toRule(row);
      }
      const row = await db.gmailWalletRule.create({
        data: {
          householdId,
          userId,
          institutionKey: data.institutionKey,
          senderDomain: data.senderDomain,
          accountLast4: data.accountLast4,
          targetWalletId: data.targetWalletId,
        },
        include: RULE_INCLUDE,
      });
      return toRule(row);
    },
    async deleteWalletRule(householdId, userId, ruleId) {
      const result = await db.gmailWalletRule.deleteMany({
        where: { id: ruleId, householdId, userId },
      });
      return result.count > 0;
    },
    async listRoutingWallets(householdId, userId) {
      const rows = await db.wallet.findMany({
        where: {
          householdId,
          OR: [{ scope: "SHARING" }, { createdByUserId: userId }],
        },
        include: {
          officialInstitution: { select: { displayName: true, normalizedName: true } },
          customInstitution: { select: { displayName: true, normalizedName: true } },
        },
        orderBy: [{ scope: "asc" }, { name: "asc" }],
      });
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        scope: row.scope,
        createdByUserId: row.createdByUserId,
        archivedAt: row.archivedAt,
        institutionNames: [
          ...(row.officialInstitution
            ? [row.officialInstitution.displayName, row.officialInstitution.normalizedName]
            : []),
          ...(row.customInstitution
            ? [row.customInstitution.displayName, row.customInstitution.normalizedName]
            : []),
        ],
      }));
    },
    async findAccessibleWallet(householdId, userId, walletId) {
      const row = await db.wallet.findFirst({
        where: {
          id: walletId,
          householdId,
          OR: [{ scope: "SHARING" }, { createdByUserId: userId }],
        },
        include: {
          officialInstitution: { select: { displayName: true, normalizedName: true } },
          customInstitution: { select: { displayName: true, normalizedName: true } },
        },
      });
      if (!row) return null;
      return {
        id: row.id,
        name: row.name,
        scope: row.scope,
        createdByUserId: row.createdByUserId,
        archivedAt: row.archivedAt,
        institutionNames: [
          ...(row.officialInstitution
            ? [row.officialInstitution.displayName, row.officialInstitution.normalizedName]
            : []),
          ...(row.customInstitution
            ? [row.customInstitution.displayName, row.customInstitution.normalizedName]
            : []),
        ],
      };
    },
    async findSyncItemByMessageId(connectionId, gmailMessageId) {
      const row = await db.gmailSyncItem.findUnique({
        where: { connectionId_gmailMessageId: { connectionId, gmailMessageId } },
      });
      return row ? numberizeItem(row) : null;
    },
    async createSyncItem(data) {
      const row = await db.gmailSyncItem.create({ data: data as never });
      return numberizeItem(row);
    },
    async listSyncItemsByUser(householdId, userId, filter) {
      const rows = await db.gmailSyncItem.findMany({
        where: {
          householdId,
          userId,
          ...(filter.status ? { status: filter.status } : {}),
        },
        orderBy: [{ receivedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        take: filter.limit,
      });
      return rows.map(numberizeItem);
    },
    async findSyncItemById(householdId, userId, itemId) {
      const row = await db.gmailSyncItem.findFirst({
        where: { id: itemId, householdId, userId },
      });
      return row ? numberizeItem(row) : null;
    },
    async updateSyncItem(householdId, userId, itemId, data) {
      const existing = await db.gmailSyncItem.findFirst({
        where: { id: itemId, householdId, userId },
        select: { id: true },
      });
      if (!existing) return null;
      const row = await db.gmailSyncItem.update({ where: { id: existing.id }, data: data as never });
      return numberizeItem(row);
    },
    async countPendingReview(householdId, userId) {
      return db.gmailSyncItem.count({
        where: { householdId, userId, status: { in: ["NEEDS_REVIEW", "DUPLICATE"] } },
      });
    },
    async findDuplicateTransaction(householdId, walletId, query) {
      const row = await db.transaction.findFirst({
        where: {
          householdId,
          walletId,
          deletedAt: null,
          type: query.type,
          amountMinor: query.amountMinor,
          occurredAt: { gte: query.from, lte: query.to },
        },
        select: { id: true },
        orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
      });
      return row;
    },
    async findTransactionById(householdId, transactionId) {
      const row = await db.transaction.findFirst({
        where: { id: transactionId, householdId },
      });
      return row ? { ...row, amountMinor: Number(row.amountMinor) } : null;
    },
    async purgeOldSyncItems(beforeDate) {
      const result = await db.gmailSyncItem.deleteMany({
        where: { createdAt: { lt: beforeDate } },
      });
      return result.count;
    },
  };
}
