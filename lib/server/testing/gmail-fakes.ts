/* TEST-ONLY in-memory Gmail repository; never imported by application code. */

import { randomUUID } from "node:crypto";
import type {
  GmailConnectionRecord,
  GmailRepository,
  GmailRoutingWallet,
  GmailSyncItemRecord,
  GmailWalletRuleRecord,
} from "../repositories/gmail";
import { createFakeStore, type FakeStore } from "./fakes";

export type FakeMembership = {
  householdId: string;
  userId: string;
  status: "PENDING" | "APPROVED" | "DECLINED" | "REVOKED";
};

export type FakeGmailStore = FakeStore & {
  gmailConnections: GmailConnectionRecord[];
  gmailWalletRules: GmailWalletRuleRecord[];
  gmailSyncItems: GmailSyncItemRecord[];
  memberships: FakeMembership[];
  walletInstitutionNames: Map<string, string[]>;
};

export function createFakeGmailStore(): FakeGmailStore {
  return {
    ...createFakeStore(),
    gmailConnections: [],
    gmailWalletRules: [],
    gmailSyncItems: [],
    memberships: [],
    walletInstitutionNames: new Map(),
  };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function connectionDefaults(
  overrides: Partial<GmailConnectionRecord> &
    Pick<GmailConnectionRecord, "householdId" | "userId" | "gmailEmail">,
): GmailConnectionRecord {
  const now = new Date();
  return {
    id: randomUUID(),
    accessTokenEnc: "enc-access",
    refreshTokenEnc: "enc-refresh",
    tokenExpiresAt: new Date(Date.now() + 3_600_000),
    status: "ACTIVE",
    fallbackWalletId: null,
    useFallbackWallet: false,
    autoSaveEnabled: true,
    autoSaveMinConfidence: 0.85,
    lastHistoryId: "100",
    watchExpiration: null,
    lastSyncedAt: null,
    lastErrorCode: null,
    reauthNotifiedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function seedGmailConnection(
  store: FakeGmailStore,
  overrides: Partial<GmailConnectionRecord> &
    Pick<GmailConnectionRecord, "householdId" | "userId" | "gmailEmail">,
): GmailConnectionRecord {
  const record = connectionDefaults(overrides);
  store.gmailConnections.push(record);
  return record;
}

export function seedGmailSyncItem(
  store: FakeGmailStore,
  overrides: Partial<GmailSyncItemRecord> &
    Pick<
      GmailSyncItemRecord,
      "connectionId" | "householdId" | "userId" | "gmailMessageId" | "status"
    >,
): GmailSyncItemRecord {
  const now = new Date();
  const record: GmailSyncItemRecord = {
    id: randomUUID(),
    gmailThreadId: null,
    receivedAt: now,
    sender: "BCA <bca@bca.co.id>",
    subject: "Bukti Transfer BCA",
    extractedJson: null,
    detectedInstitutionKey: null,
    detectedAccountLast4: null,
    resolvedWalletId: null,
    routingReason: null,
    confidence: null,
    sourceFingerprint: null,
    transactionId: null,
    duplicateOfTransactionId: null,
    errorCode: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
  store.gmailSyncItems.push(record);
  return record;
}

function routingWalletFor(store: FakeGmailStore, walletId: string): GmailRoutingWallet | null {
  const wallet = store.wallets.find(
    (item) => item.id === walletId && item.archivedAt === null,
  ) ?? store.wallets.find((item) => item.id === walletId);
  if (!wallet) return null;
  return {
    id: wallet.id,
    name: wallet.name,
    scope: wallet.scope,
    createdByUserId: wallet.createdByUserId,
    archivedAt: wallet.archivedAt,
    institutionNames:
      store.walletInstitutionNames.get(wallet.id) ??
      (wallet.institution ? [wallet.institution.name] : []),
  };
}

function findVisibleWallet(
  store: FakeGmailStore,
  householdId: string,
  userId: string,
  walletId: string,
): GmailRoutingWallet | null {
  const wallet = store.wallets.find(
    (item) =>
      item.id === walletId &&
      item.householdId === householdId &&
      (item.scope === "SHARING" || item.createdByUserId === userId),
  );
  if (!wallet) return null;
  return routingWalletFor(store, wallet.id);
}

function ruleWithWallet(store: FakeGmailStore, rule: GmailWalletRuleRecord): GmailWalletRuleRecord {
  const target = store.wallets.find((wallet) => wallet.id === rule.targetWalletId);
  return {
    ...rule,
    targetWalletName: target?.name ?? null,
    targetWalletScope: target?.scope ?? null,
    targetWalletArchivedAt: target?.archivedAt ?? null,
  };
}

export function createFakeGmailRepository(store: FakeGmailStore): GmailRepository {
  const findConnection = (predicate: (item: GmailConnectionRecord) => boolean) =>
    store.gmailConnections.find(predicate) ?? null;

  return {
    async listConnectionsByUser(householdId, userId) {
      return store.gmailConnections
        .filter((item) => item.householdId === householdId && item.userId === userId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map(clone);
    },
    async findConnectionById(householdId, userId, connectionId) {
      const row = findConnection(
        (item) =>
          item.id === connectionId &&
          item.householdId === householdId &&
          item.userId === userId,
      );
      return row ? clone(row) : null;
    },
    async findConnectionByUserEmail(householdId, userId, gmailEmail) {
      const row = findConnection(
        (item) =>
          item.householdId === householdId &&
          item.userId === userId &&
          item.gmailEmail === gmailEmail,
      );
      return row ? clone(row) : null;
    },
    async findActiveConnectionByHouseholdEmail(householdId, gmailEmail) {
      const row = findConnection(
        (item) =>
          item.householdId === householdId &&
          item.gmailEmail === gmailEmail &&
          item.status !== "DISCONNECTED",
      );
      return row ? clone(row) : null;
    },
    async findActiveConnectionsByEmail(gmailEmail) {
      return store.gmailConnections
        .filter((item) => item.gmailEmail === gmailEmail && item.status === "ACTIVE")
        .map(clone);
    },
    async listActiveConnections() {
      return store.gmailConnections.filter((item) => item.status === "ACTIVE").map(clone);
    },
    async listExpiringWatches(beforeDate) {
      return store.gmailConnections
        .filter(
          (item) =>
            item.status === "ACTIVE" &&
            (item.watchExpiration === null || item.watchExpiration < beforeDate),
        )
        .map(clone);
    },
    async isApprovedMember(householdId, userId) {
      return store.memberships.some(
        (item) =>
          item.householdId === householdId &&
          item.userId === userId &&
          item.status === "APPROVED",
      );
    },
    async upsertConnection(householdId, userId, data) {
      const existing = store.gmailConnections.find(
        (item) => item.userId === userId && item.gmailEmail === data.gmailEmail,
      );
      if (existing) {
        const resetSettings =
          existing.householdId !== householdId || existing.status === "DISCONNECTED";
        Object.assign(existing, {
          householdId,
          accessTokenEnc: data.accessTokenEnc,
          refreshTokenEnc: data.refreshTokenEnc,
          tokenExpiresAt: data.tokenExpiresAt,
          status: data.status ?? "ACTIVE",
          lastHistoryId: data.lastHistoryId ?? null,
          watchExpiration: data.watchExpiration ?? null,
          lastErrorCode: data.lastErrorCode ?? null,
          reauthNotifiedAt: data.reauthNotifiedAt ?? null,
          ...(resetSettings ? { fallbackWalletId: null, useFallbackWallet: false } : {}),
          updatedAt: new Date(),
        });
        return clone(existing);
      }
      const record = connectionDefaults({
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
      });
      store.gmailConnections.push(record);
      return clone(record);
    },
    async updateConnection(id, data) {
      const row = store.gmailConnections.find((item) => item.id === id);
      if (!row) throw new Error("connection not found");
      Object.assign(row, data, { updatedAt: new Date() });
      return clone(row);
    },
    async listWalletRulesByUser(householdId, userId) {
      return store.gmailWalletRules
        .filter((item) => item.householdId === householdId && item.userId === userId)
        .map((item) => clone(ruleWithWallet(store, item)));
    },
    async upsertWalletRule(householdId, userId, data) {
      const existing = store.gmailWalletRules.find(
        (item) =>
          item.userId === userId &&
          item.institutionKey === data.institutionKey &&
          item.accountLast4 === data.accountLast4,
      );
      if (existing) {
        Object.assign(existing, {
          householdId,
          senderDomain: data.senderDomain,
          targetWalletId: data.targetWalletId,
          updatedAt: new Date(),
        });
        return clone(ruleWithWallet(store, existing));
      }
      const now = new Date();
      const record: GmailWalletRuleRecord = {
        id: randomUUID(),
        householdId,
        userId,
        institutionKey: data.institutionKey,
        senderDomain: data.senderDomain,
        accountLast4: data.accountLast4,
        targetWalletId: data.targetWalletId,
        targetWalletName: null,
        targetWalletScope: null,
        targetWalletArchivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      store.gmailWalletRules.push(record);
      return clone(ruleWithWallet(store, record));
    },
    async deleteWalletRule(householdId, userId, ruleId) {
      const index = store.gmailWalletRules.findIndex(
        (item) => item.id === ruleId && item.householdId === householdId && item.userId === userId,
      );
      if (index < 0) return false;
      store.gmailWalletRules.splice(index, 1);
      return true;
    },
    async listRoutingWallets(householdId, userId) {
      return store.wallets
        .filter(
          (wallet) =>
            wallet.householdId === householdId &&
            (wallet.scope === "SHARING" || wallet.createdByUserId === userId),
        )
        .map((wallet) => routingWalletFor(store, wallet.id))
        .filter((wallet): wallet is GmailRoutingWallet => wallet !== null);
    },
    async findAccessibleWallet(householdId, userId, walletId) {
      return findVisibleWallet(store, householdId, userId, walletId);
    },
    async findSyncItemByMessageId(connectionId, gmailMessageId) {
      const row = store.gmailSyncItems.find(
        (item) =>
          item.connectionId === connectionId && item.gmailMessageId === gmailMessageId,
      );
      return row ? clone(row) : null;
    },
    async createSyncItem(data) {
      const now = new Date();
      const record: GmailSyncItemRecord = {
        id: randomUUID(),
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      store.gmailSyncItems.push(record);
      return clone(record);
    },
    async listSyncItemsByUser(householdId, userId, filter) {
      return store.gmailSyncItems
        .filter(
          (item) =>
            item.householdId === householdId &&
            item.userId === userId &&
            (!filter.status || item.status === filter.status),
        )
        .sort(
          (a, b) =>
            b.receivedAt.getTime() - a.receivedAt.getTime() ||
            b.createdAt.getTime() - a.createdAt.getTime() ||
            b.id.localeCompare(a.id),
        )
        .slice(0, filter.limit)
        .map(clone);
    },
    async findSyncItemById(householdId, userId, itemId) {
      const row = store.gmailSyncItems.find(
        (item) => item.id === itemId && item.householdId === householdId && item.userId === userId,
      );
      return row ? clone(row) : null;
    },
    async updateSyncItem(householdId, userId, itemId, data) {
      const row = store.gmailSyncItems.find(
        (item) => item.id === itemId && item.householdId === householdId && item.userId === userId,
      );
      if (!row) return null;
      Object.assign(row, data, { updatedAt: new Date() });
      return clone(row);
    },
    async countPendingReview(householdId, userId) {
      return store.gmailSyncItems.filter(
        (item) =>
          item.householdId === householdId &&
          item.userId === userId &&
          (item.status === "NEEDS_REVIEW" || item.status === "DUPLICATE"),
      ).length;
    },
    async findDuplicateTransaction(householdId, walletId, query) {
      const row = store.transactions
        .filter(
          (tx) =>
            tx.householdId === householdId &&
            tx.walletId === walletId &&
            tx.deletedAt === null &&
            tx.type === query.type &&
            tx.amountMinor === query.amountMinor &&
            tx.occurredAt >= query.from &&
            tx.occurredAt <= query.to,
        )
        .sort(
          (a, b) =>
            b.occurredAt.getTime() - a.occurredAt.getTime() ||
            b.createdAt.getTime() - a.createdAt.getTime(),
        )[0];
      return row ? { id: row.id } : null;
    },
    async findTransactionById(householdId, transactionId) {
      const row = store.transactions.find(
        (tx) => tx.id === transactionId && tx.householdId === householdId,
      );
      return row ? clone(row) : null;
    },
    async purgeOldSyncItems(beforeDate) {
      const kept = store.gmailSyncItems.filter((item) => item.createdAt >= beforeDate);
      const removed = store.gmailSyncItems.length - kept.length;
      store.gmailSyncItems = kept;
      return removed;
    },
  };
}
