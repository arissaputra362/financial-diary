import { randomUUID } from "node:crypto";
import { roundMoneyValue } from "@/lib/money-input";
import type { TransactionDTO, WalletScope } from "@/types/api";
import type { CreateBalanceAdjustmentParsed } from "../contracts/adjustments";
import { forbidden, noBalanceChange, notFound, unprocessable, walletUnavailable } from "../errors";
import { isFutureDateOnly, dateOnlyToNoonJakarta } from "../jakarta";
import type { LedgerRepositories, WalletActor } from "../repositories/ledger";
import { computeRequestHash, IdempotencyService } from "./idempotency";
import { toTransactionDTO } from "./transaction";
import type { LedgerTransaction, ServiceResult } from "./types";

const ADJUSTMENT_PATH = "/api/wallets/adjustments";
const DEFAULT_NOTE = "Penyesuaian saldo";

export class AdjustmentService {
  constructor(
    private readonly repos: LedgerRepositories,
    private readonly transaction: LedgerTransaction,
    private readonly idempotency: IdempotencyService,
  ) {}

  create(
    actor: WalletActor,
    input: CreateBalanceAdjustmentParsed,
    idempotencyKey?: string,
  ): Promise<ServiceResult> {
    if (isFutureDateOnly(input.occurredAt)) {
      return Promise.reject(unprocessable({ occurredAt: ["Tanggal tidak boleh di masa depan."] }));
    }
    const run = (repos: LedgerRepositories) => this.persistCreate(repos, actor, input);
    if (idempotencyKey) {
      const hash = computeRequestHash("POST", ADJUSTMENT_PATH, {
        occurredAt: input.occurredAt,
        note: input.note ?? null,
        includeInBudget: input.includeInBudget,
        items: input.items.map((item) => ({
          walletId: item.walletId,
          actualBalanceMinor: item.actualBalanceMinor,
          note: item.note ?? null,
        })),
      });
      return this.idempotency.run(actor.userId, idempotencyKey, hash, run);
    }
    return this.transaction(run);
  }

  undo(actor: WalletActor, batchId: string): Promise<ServiceResult> {
    return this.transaction(async (repos) => {
      const undoneCount = await repos.transaction.softDeleteAdjustmentBatch(
        actor.householdId,
        batchId,
        actor.userId,
      );
      return { status: 200, body: { batchId, undoneCount } };
    });
  }

  private async persistCreate(
    repos: LedgerRepositories,
    actor: WalletActor,
    input: CreateBalanceAdjustmentParsed,
  ): Promise<ServiceResult> {
    const wallets = [];
    for (const item of input.items) {
      const wallet = await repos.wallet.findByIdAnyWallet(actor.householdId, item.walletId);
      if (!wallet) throw notFound("Dompet tidak ditemukan.");
      if (wallet.archivedAt) throw walletUnavailable();
      if (wallet.scope === "PERSONAL" && wallet.createdByUserId !== actor.userId) {
        throw forbidden("ACCESS_DENIED", "Kamu tidak punya akses untuk menyesuaikan dompet ini.");
      }
      wallets.push(wallet);
    }

    const lockOrder = [...wallets].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const wallet of lockOrder) {
      const locked = await repos.wallet.lockWallet(wallet.id);
      if (!locked) throw notFound("Dompet tidak ditemukan.");
    }

    const balances = await repos.wallet.balances(actor.householdId);
    const balanceByWallet = new Map(balances.map((row) => [row.walletId, row.balanceMinor]));
    const globalNote = input.note?.trim() || DEFAULT_NOTE;
    const occurredAt = dateOnlyToNoonJakarta(input.occurredAt);
    const batchId = randomUUID();
    const transactions: TransactionDTO[] = [];

    for (let index = 0; index < input.items.length; index += 1) {
      const item = input.items[index]!;
      const wallet = wallets[index]!;
      const currentBalance = balanceByWallet.get(wallet.id) ?? wallet.openingBalanceMinor;
      const diff = roundMoneyValue(item.actualBalanceMinor - currentBalance);
      if (diff === 0) continue;
      const row = await repos.transaction.create({
        householdId: actor.householdId,
        createdByUserId: actor.userId,
        type: diff > 0 ? "MONEY_IN" : "MONEY_OUT",
        amountMinor: Math.abs(diff),
        category: "adjustment",
        merchant: null,
        note: item.note?.trim() || globalNote,
        occurredAt,
        source: "ADJUSTMENT",
        adjustmentBatchId: batchId,
        excludeFromBudget: !input.includeInBudget,
        walletId: wallet.id,
      });
      transactions.push(
        toTransactionDTO(row, {
          id: wallet.id,
          name: wallet.name,
          scope: wallet.scope as WalletScope,
        }),
      );
    }

    if (transactions.length === 0) throw noBalanceChange();

    return {
      status: 201,
      body: { batchId, adjustedCount: transactions.length, transactions },
    };
  }
}
