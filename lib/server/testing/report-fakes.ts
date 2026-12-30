/*
  TEST-ONLY in-memory monthly report seam. Mirrors the SQL semantics in
  lib/server/repositories/reports.ts so route tests exercise the real service
  and the same invariant without a database. Never imported by application code.
*/

import type { DashboardFakeStore } from "./dashboard-fakes";
import type {
  ReportAggregate,
  ReportCategorySum,
  ReportRepository,
  ReportWalletRecord,
} from "../repositories/reports";
import type { TransactionRecord, WalletActor, WalletRecord } from "../repositories/ledger";
import { jakartaDateOnly } from "../jakarta";

export function fakeReportWallet(overrides: Partial<WalletRecord> = {}): WalletRecord {
  return {
    id: "w-shared",
    householdId: "hh",
    createdByUserId: "owner-fake",
    createdByDisplayName: "Owner",
    scope: "SHARING",
    name: "Dompet Keluarga",
    purpose: null,
    openingBalanceMinor: 0,
    officialInstitutionId: null,
    customInstitutionId: null,
    institution: null,
    archivedAt: null,
    archivedByUserId: null,
    systemKey: null,
    createdAt: new Date("2026-01-01T00:00:00+07:00"),
    updatedAt: new Date("2026-01-01T00:00:00+07:00"),
    ...overrides,
  };
}

function datesBetween(startDateOnly: string, endDateOnly: string): string[] {
  const [year, month, day] = startDateOnly.split("-").map(Number);
  const cursor = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1));
  const end = new Date(`${endDateOnly}T00:00:00.000Z`);
  const dates: string[] = [];
  while (cursor.getTime() <= end.getTime()) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function activeInPeriod(rows: TransactionRecord[], walletIds: Set<string>, start: Date, end: Date) {
  return rows.filter(
    (row) =>
      row.deletedAt === null &&
      walletIds.has(row.walletId) &&
      row.occurredAt.getTime() >= start.getTime() &&
      row.occurredAt.getTime() <= end.getTime(),
  );
}

function netOf(rows: TransactionRecord[]): number {
  return rows.reduce(
    (total, row) => total + (row.type === "MONEY_IN" ? row.amountMinor : -row.amountMinor),
    0,
  );
}

export function createReportFake(store: DashboardFakeStore): ReportRepository {
  const scoped = (actor: WalletActor, scope: "PERSONAL" | "SHARING", walletId?: string, walletIds?: string[]) =>
    store.wallets.filter(
      (wallet) =>
        wallet.householdId === actor.householdId &&
        wallet.scope === scope &&
        (scope !== "PERSONAL" || wallet.createdByUserId === actor.userId) &&
        (!walletId || wallet.id === walletId) &&
        (walletIds === undefined || walletIds.includes(wallet.id)),
    );

  const hasActiveInPeriod = (walletId: string, start: Date, end: Date) =>
    store.transactions.some(
      (row) =>
        row.walletId === walletId &&
        row.deletedAt === null &&
        row.occurredAt.getTime() >= start.getTime() &&
        row.occurredAt.getTime() <= end.getTime(),
    );

  return {
    async listScopedWallets(actor, scope, walletId, walletIds) {
      return scoped(actor, scope, walletId, walletIds).map<ReportWalletRecord>((wallet) => ({
        id: wallet.id,
        name: wallet.name,
        scope: wallet.scope,
        openingBalanceMinor: wallet.openingBalanceMinor,
        archivedAt: wallet.archivedAt,
        createdAt: wallet.createdAt,
      }));
    },

    async listVisibleWalletIds(actor, walletIds, scope) {
      return store.wallets
        .filter((wallet) =>
          wallet.householdId === actor.householdId &&
          walletIds.includes(wallet.id) &&
          (scope === "all" || wallet.scope === scope) &&
          (wallet.scope === "SHARING" || wallet.createdByUserId === actor.userId),
        )
        .map((wallet) => wallet.id);
    },

    async activityWalletSummary(actor, { period, walletIds, scope }) {
      const wallets = store.wallets.filter((wallet) =>
        wallet.householdId === actor.householdId &&
        (scope === "all" || wallet.scope === scope) &&
        (wallet.scope === "SHARING" || wallet.createdByUserId === actor.userId) &&
        (walletIds.length === 0 || walletIds.includes(wallet.id)),
      );
      const periodWallets = wallets.filter((wallet) =>
        wallet.createdAt.getTime() <= period.end.getTime() || hasActiveInPeriod(wallet.id, period.start, period.end),
      );
      const periodIds = new Set(periodWallets.map((wallet) => wallet.id));
      const transactions = activeInPeriod(store.transactions, periodIds, period.start, period.end);
      const before = store.transactions.filter((row) =>
        row.deletedAt === null && periodIds.has(row.walletId) && row.occurredAt.getTime() < period.start.getTime(),
      );
      const openingMinor =
        periodWallets.reduce((sum, wallet) => sum + (wallet.createdAt.getTime() < period.start.getTime() ? wallet.openingBalanceMinor : 0), 0) +
        netOf(before);
      const newWalletOpening = periodWallets.reduce((sum, wallet) =>
        sum + (wallet.createdAt.getTime() >= period.start.getTime() ? wallet.openingBalanceMinor : 0), 0,
      );
      const moneyInMinor = transactions.reduce((sum, row) => {
        if (row.type !== "MONEY_IN") return sum;
        if (row.transferGroupId === null) return row.excludeFromBudget ? sum : sum + row.amountMinor;
        const pairedWalletSelected = store.transactions.some((peer) =>
          peer.id !== row.id && peer.transferGroupId === row.transferGroupId && peer.deletedAt === null && periodIds.has(peer.walletId),
        );
        return pairedWalletSelected ? sum : sum + row.amountMinor;
      }, 0);
      const moneyOutMinor = transactions.reduce((sum, row) => {
        if (row.type !== "MONEY_OUT") return sum;
        if (row.transferGroupId === null) return row.excludeFromBudget ? sum : sum + row.amountMinor;
        const pairedWalletSelected = store.transactions.some((peer) =>
          peer.id !== row.id && peer.transferGroupId === row.transferGroupId && peer.deletedAt === null && periodIds.has(peer.walletId),
        );
        return pairedWalletSelected ? sum : sum + row.amountMinor;
      }, 0);
      return {
        openingMinor,
        moneyInMinor,
        moneyOutMinor,
        closingMinor: openingMinor + newWalletOpening + netOf(transactions),
      };
    },

    async aggregate(actor, { scope, walletId, walletIds, transferWalletIds, period, previous }): Promise<ReportAggregate> {
      const wallets = scoped(actor, scope, walletId, walletIds);
      const periodWallets = wallets.filter(
        (wallet) =>
          wallet.createdAt.getTime() <= period.end.getTime() ||
          hasActiveInPeriod(wallet.id, period.start, period.end),
      );
      const prevWallets = wallets.filter(
        (wallet) =>
          wallet.createdAt.getTime() <= previous.end.getTime() ||
          hasActiveInPeriod(wallet.id, previous.start, previous.end),
      );

      const periodIds = new Set(periodWallets.map((wallet) => wallet.id));
      const prevIds = new Set(prevWallets.map((wallet) => wallet.id));

      const periodTx = activeInPeriod(store.transactions, periodIds, period.start, period.end);
      const prevTx = activeInPeriod(store.transactions, prevIds, previous.start, previous.end);
      const beforeTx = store.transactions.filter(
        (row) =>
          row.deletedAt === null &&
          periodIds.has(row.walletId) &&
          row.occurredAt.getTime() < period.start.getTime(),
      );
      const prevBeforeTx = store.transactions.filter(
        (row) =>
          row.deletedAt === null &&
          prevIds.has(row.walletId) &&
          row.occurredAt.getTime() < previous.start.getTime(),
      );

      const openingMinor =
        periodWallets
          .filter((wallet) => wallet.createdAt.getTime() < period.start.getTime())
          .reduce((total, wallet) => total + wallet.openingBalanceMinor, 0) +
        netOf(beforeTx);
      const newWalletOpeningMinor = periodWallets
        .filter((wallet) => wallet.createdAt.getTime() >= period.start.getTime())
        .reduce((total, wallet) => total + wallet.openingBalanceMinor, 0);

      const netMinor = netOf(periodTx);
      const moneyInMinor = periodTx
        .filter((row) => row.transferGroupId === null && row.type === "MONEY_IN" && !row.excludeFromBudget)
        .reduce((total, row) => total + row.amountMinor, 0);
      const moneyOutMinor = periodTx
        .filter((row) => row.transferGroupId === null && row.type === "MONEY_OUT" && !row.excludeFromBudget)
        .reduce((total, row) => total + row.amountMinor, 0);
      const isCrossingTransfer = (row: TransactionRecord, selection: Set<string>) =>
        row.transferGroupId !== null && !store.transactions.some((peer) =>
          peer.id !== row.id && peer.transferGroupId === row.transferGroupId && peer.deletedAt === null && selection.has(peer.walletId),
        );
      const transferSelection = transferWalletIds === undefined ? null : new Set(transferWalletIds);
      const transferInMinor = periodTx
        .filter((row) => row.transferGroupId !== null && row.type === "MONEY_IN" &&
          (transferSelection === null || isCrossingTransfer(row, transferSelection)))
        .reduce((total, row) => total + row.amountMinor, 0);
      const transferOutMinor = periodTx
        .filter((row) => row.transferGroupId !== null && row.type === "MONEY_OUT" &&
          (transferSelection === null || isCrossingTransfer(row, transferSelection)))
        .reduce((total, row) => total + row.amountMinor, 0);

      const prevOpening =
        prevWallets
          .filter((wallet) => wallet.createdAt.getTime() < previous.start.getTime())
          .reduce((total, wallet) => total + wallet.openingBalanceMinor, 0) +
        netOf(prevBeforeTx);
      const prevNewOpening = prevWallets
        .filter((wallet) => wallet.createdAt.getTime() >= previous.start.getTime())
        .reduce((total, wallet) => total + wallet.openingBalanceMinor, 0);
      const prevNet = netOf(prevTx);
      const prevMoneyIn = prevTx
        .filter((row) => row.transferGroupId === null && row.type === "MONEY_IN" && !row.excludeFromBudget)
        .reduce((total, row) => total + row.amountMinor, 0);
      const prevMoneyOut = prevTx
        .filter((row) => row.transferGroupId === null && row.type === "MONEY_OUT" && !row.excludeFromBudget)
        .reduce((total, row) => total + row.amountMinor, 0);
      const prevTransferIn = prevTx
        .filter((row) => row.transferGroupId !== null && row.type === "MONEY_IN" &&
          (transferSelection === null || isCrossingTransfer(row, transferSelection)))
        .reduce((total, row) => total + row.amountMinor, 0);
      const prevTransferOut = prevTx
        .filter((row) => row.transferGroupId !== null && row.type === "MONEY_OUT" &&
          (transferSelection === null || isCrossingTransfer(row, transferSelection)))
        .reduce((total, row) => total + row.amountMinor, 0);

      const categoryMap = new Map<string, ReportCategorySum>();
      for (const row of periodTx) {
        if (row.transferGroupId !== null || row.excludeFromBudget) continue;
        const key = `${row.type}:${row.category ?? ""}`;
        const current = categoryMap.get(key);
        if (current) current.amountMinor += row.amountMinor;
        else {
          categoryMap.set(key, {
            type: row.type,
            category: row.category,
            amountMinor: row.amountMinor,
          });
        }
      }

      const dailyDates = datesBetween(period.periodStartDateOnly, period.periodEndDateOnly);
      const dailyNet = new Map<string, number>();
      for (const row of periodTx) {
        const key = jakartaDateOnly(row.occurredAt);
        dailyNet.set(
          key,
          (dailyNet.get(key) ?? 0) + (row.type === "MONEY_IN" ? row.amountMinor : -row.amountMinor),
        );
      }
      let running = openingMinor + newWalletOpeningMinor;
      const dailyBalances = dailyDates.map((date) => {
        running += dailyNet.get(date) ?? 0;
        return { date, closingMinor: running };
      });

      const hasBackdatedNewWallet = periodWallets.some(
        (wallet) =>
          wallet.createdAt.getTime() >= period.start.getTime() &&
          store.transactions.some(
            (row) =>
              row.walletId === wallet.id &&
              row.deletedAt === null &&
              row.occurredAt.getTime() < wallet.createdAt.getTime(),
          ),
      );

      const previousClosing = prevOpening + prevNewOpening + prevNet;

      return {
        openingMinor,
        newWalletOpeningMinor,
        moneyInMinor,
        moneyOutMinor,
        netMinor,
        transferInMinor,
        transferOutMinor,
        transactionCount: periodTx.length,
        hasBackdatedNewWallet,
        categories: [...categoryMap.values()],
        dailyBalances,
        previous: {
          hasData: prevTx.length > 0,
          closingMinor: previousClosing,
          netMinor: prevNet,
          moneyInMinor: prevMoneyIn,
          moneyOutMinor: prevMoneyOut,
          transferInMinor: prevTransferIn,
          transferOutMinor: prevTransferOut,
        },
      };
    },

    async categorySums(actor, { scope, walletId, walletIds, period }) {
      const wallets = scoped(actor, scope, walletId, walletIds).filter(
        (wallet) =>
          wallet.createdAt.getTime() <= period.end.getTime() ||
          hasActiveInPeriod(wallet.id, period.start, period.end),
      );
      const ids = new Set(wallets.map((wallet) => wallet.id));
      const rows = activeInPeriod(store.transactions, ids, period.start, period.end);
      const map = new Map<string, { type: "MONEY_IN" | "MONEY_OUT"; category: string | null; amountMinor: number; count: number }>();
      for (const row of rows) {
        if (row.transferGroupId !== null || row.excludeFromBudget) continue;
        const key = `${row.type}:${row.category ?? ""}`;
        const current = map.get(key);
        if (current) {
          current.amountMinor += row.amountMinor;
          current.count += 1;
        } else {
          map.set(key, {
            type: row.type,
            category: row.category,
            amountMinor: row.amountMinor,
            count: 1,
          });
        }
      }
      return [...map.values()];
    },

    async monthlyCategorySums(actor, { scope, walletId, walletIds, period }) {
      const wallets = scoped(actor, scope, walletId, walletIds).filter(
        (wallet) =>
          wallet.createdAt.getTime() <= period.end.getTime() ||
          hasActiveInPeriod(wallet.id, period.start, period.end),
      );
      const ids = new Set(wallets.map((wallet) => wallet.id));
      const rows = activeInPeriod(store.transactions, ids, period.start, period.end);
      const map = new Map<string, {
        month: string;
        type: "MONEY_IN" | "MONEY_OUT";
        category: string | null;
        amountMinor: number;
        count: number;
      }>();
      for (const row of rows) {
        if (row.transferGroupId !== null || row.excludeFromBudget) continue;
        const month = jakartaDateOnly(row.occurredAt).slice(0, 7);
        const key = `${month}:${row.type}:${row.category ?? ""}`;
        const current = map.get(key);
        if (current) {
          current.amountMinor += row.amountMinor;
          current.count += 1;
        } else {
          map.set(key, {
            month,
            type: row.type,
            category: row.category,
            amountMinor: row.amountMinor,
            count: 1,
          });
        }
      }
      return [...map.values()];
    },

    async recurringPatterns(actor, { scope, walletId, walletIds, period }) {
      const wallets = scoped(actor, scope, walletId, walletIds).filter(
        (wallet) =>
          wallet.createdAt.getTime() <= period.end.getTime() ||
          hasActiveInPeriod(wallet.id, period.start, period.end),
      );
      const ids = new Set(wallets.map((wallet) => wallet.id));
      const rows = activeInPeriod(store.transactions, ids, period.start, period.end);
      const map = new Map<string, { label: string; month: string; amountMinor: number }>();
      for (const row of rows) {
        if (row.transferGroupId !== null || row.type !== "MONEY_OUT" || row.excludeFromBudget) continue;
        const label = row.merchant?.trim() || row.note?.trim() || row.category;
        if (!label) continue;
        const month = jakartaDateOnly(row.occurredAt).slice(0, 7);
        const key = `${label}:${month}`;
        const current = map.get(key);
        if (current) current.amountMinor += row.amountMinor;
        else map.set(key, { label, month, amountMinor: row.amountMinor });
      }
      return [...map.values()];
    },

    async budgetForPeriod(actor, { scope, periodStart, start, end }) {
      if (scope === "SHARING") {
        const row = store.budgets.find(
          (item) =>
            item.householdId === actor.householdId &&
            item.periodStart.getTime() === periodStart.getTime() &&
            !item.deletedAt,
        );
        if (!row) return null;
        const walletIds = new Set(
          store.wallets
            .filter((wallet) => wallet.householdId === actor.householdId && wallet.scope === "SHARING")
            .map((wallet) => wallet.id),
        );
        const periodRows = activeInPeriod(store.transactions, walletIds, start, end);
        const regularSpentMinor = periodRows.reduce(
          (sum, transaction) =>
            transaction.type === "MONEY_OUT" && transaction.transferGroupId === null && !transaction.excludeFromBudget
              ? sum + transaction.amountMinor
              : sum,
          0,
        );
        const transferOutRows = periodRows.filter(
          (transaction) => transaction.type === "MONEY_OUT" && transaction.transferGroupId !== null,
        );
        const transferGroups = new Set(
          transferOutRows.map((transaction) => transaction.transferGroupId).filter((id): id is string => id !== null),
        );
        const personalInboundGroups = new Set(
          store.transactions
            .filter((transaction) =>
              transaction.householdId === actor.householdId &&
              transaction.deletedAt === null &&
              transaction.type === "MONEY_IN" &&
              transaction.transferGroupId !== null &&
              transferGroups.has(transaction.transferGroupId) &&
              store.wallets.find((wallet) => wallet.id === transaction.walletId)?.scope === "PERSONAL",
            )
            .map((transaction) => transaction.transferGroupId)
            .filter((id): id is string => id !== null),
        );
        const transferredToPersonalMinor = transferOutRows.reduce(
          (sum, transaction) =>
            transaction.transferGroupId && personalInboundGroups.has(transaction.transferGroupId)
              ? sum + transaction.amountMinor
              : sum,
          0,
        );
        return {
          amountMinor: row.amountMinor,
          spentMinor: regularSpentMinor + transferredToPersonalMinor,
        };
      }
      const row = store.personalBudgets.find(
        (item) =>
          item.householdId === actor.householdId &&
          item.userId === actor.userId &&
          item.periodStart.getTime() === periodStart.getTime() &&
          !item.deletedAt,
      );
      if (!row) return null;
      const walletIds = new Set(
        store.wallets
          .filter((wallet) =>
            wallet.householdId === actor.householdId &&
            wallet.scope === "PERSONAL" &&
            wallet.createdByUserId === actor.userId,
          )
          .map((wallet) => wallet.id),
      );
      const spentMinor = activeInPeriod(store.transactions, walletIds, start, end).reduce(
        (sum, transaction) =>
          transaction.type === "MONEY_OUT" && transaction.transferGroupId === null
            ? sum + transaction.amountMinor
            : sum,
        0,
      );
      return { amountMinor: row.amountMinor, spentMinor };
    },
  };
}
