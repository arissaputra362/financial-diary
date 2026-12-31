/*
  RecurringBillService (Retention Phase 1 · Tagihan Rutin).
  PERSONAL bills belong to their creator only; SHARING bills are visible to all
  approved members, while create/update/delete stay OWNER-only (matching the
  shared-budget rule). Pay and undo-pay are allowed for any member who can see
  the bill. A partial unique index allows only one active payment per period.
*/

import { daysBetweenDateOnly, jakartaDateOnly } from "../jakarta";
import {
  conflict,
  forbidden,
  notFound,
  unprocessable,
  walletUnavailable,
} from "../errors";
import { MONEY_OUT_CATEGORIES } from "../contracts/transactions";
import type {
  CreateRecurringBillInput,
  UpdateRecurringBillInput,
} from "../contracts/retention";
import type {
  BudgetCycleRepository,
  LedgerRepositories,
  PersonalBudgetCycleRepository,
  RecurringBillPaymentRecord,
  RecurringBillRecord,
  WalletActor,
} from "../repositories/ledger";
import type {
  RecurringBillDTO,
  TransactionDTO,
  UpcomingBillDTO,
  WalletRefDTO,
} from "@/types/api";
import { dueDateInPeriod, resolveActiveBudgetCycle } from "./bill-period";
import { computeRequestHash, IdempotencyService } from "./idempotency";
import { PeriodService, type MonthPeriod } from "./period";
import { toTransactionDTO } from "./transaction";
import type { LedgerTransaction, ServiceResult } from "./types";

const MANAGE_SHARED_DENIED = "Hanya pemilik keluarga yang dapat mengelola tagihan bersama.";
const UPCOMING_WINDOW_DAYS = 7;

type BillScopeFilter = "shared" | "personal" | "all";

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export class RecurringBillService {
  constructor(
    private readonly repos: LedgerRepositories,
    private readonly transaction: LedgerTransaction,
    private readonly idempotency: IdempotencyService,
    private readonly periods: PeriodService,
    private readonly householdCycles: BudgetCycleRepository,
    private readonly personalCycles: PersonalBudgetCycleRepository,
  ) {}

  private canView(actor: WalletActor, bill: RecurringBillRecord): boolean {
    return bill.scope === "SHARING" || bill.createdByUserId === actor.userId;
  }

  private canManage(actor: WalletActor, bill: RecurringBillRecord): boolean {
    return bill.scope === "SHARING"
      ? actor.role === "OWNER"
      : bill.createdByUserId === actor.userId;
  }

  private async periodFor(actor: WalletActor, scope: "SHARING" | "PERSONAL", now: Date): Promise<MonthPeriod> {
    const today = jakartaDateOnly(now);
    const settings =
      scope === "SHARING"
        ? await this.householdCycles.findHousehold(actor.householdId)
        : await this.personalCycles.findByUser(actor.householdId, actor.userId);
    return this.periods.periodForDateOnly(today, resolveActiveBudgetCycle(settings, today));
  }

  private async validateWalletForScope(
    actor: WalletActor,
    scope: "SHARING" | "PERSONAL",
    walletId: string,
  ): Promise<void> {
    const wallet = await this.repos.wallet.findById(actor, walletId);
    if (!wallet) throw notFound("Dompet tidak ditemukan.");
    if (scope === "SHARING" && wallet.scope !== "SHARING") {
      throw unprocessable({ walletId: ["Tagihan bersama wajib memakai dompet bersama."] });
    }
    if (scope === "PERSONAL" && (wallet.scope !== "PERSONAL" || wallet.createdByUserId !== actor.userId)) {
      throw unprocessable({ walletId: ["Tagihan pribadi wajib memakai dompet pribadimu."] });
    }
    if (wallet.archivedAt) throw walletUnavailable();
  }

  private async walletRefs(householdId: string, bills: RecurringBillRecord[]) {
    const refs = await this.repos.wallet.findManyByIdsAnyWallet(
      householdId,
      bills.map((bill) => bill.walletId),
    );
    return new Map<string, WalletRefDTO>(
      refs.map((ref) => [ref.id, { id: ref.id, name: ref.name, scope: ref.scope }]),
    );
  }

  private toDTO(
    bill: RecurringBillRecord,
    period: MonthPeriod,
    payment: RecurringBillPaymentRecord | null,
    wallet: WalletRefDTO | null,
    today: string,
  ): RecurringBillDTO {
    const dueDate = dueDateInPeriod(period.periodStartDateOnly, period.periodEndDateOnly, bill.dueDay);
    return {
      id: bill.id,
      scope: bill.scope,
      name: bill.name,
      amountMinor: bill.amountMinor,
      dueDay: bill.dueDay,
      category: bill.category,
      walletId: bill.walletId,
      wallet,
      note: bill.note,
      isActive: bill.isActive,
      createdByUserId: bill.createdByUserId,
      dueDate,
      daysUntilDue: dueDate ? daysBetweenDateOnly(today, dueDate) : null,
      paidThisPeriod: payment !== null,
      paidAt: payment ? payment.paidAt.toISOString() : null,
      paymentTransactionId: payment ? payment.transactionId : null,
      createdAt: bill.createdAt.toISOString(),
      updatedAt: bill.updatedAt.toISOString(),
    };
  }

  private async toDTOs(
    actor: WalletActor,
    bills: RecurringBillRecord[],
    now: Date,
  ): Promise<RecurringBillDTO[]> {
    return this.toDTOsWithRepos(this.repos, actor, bills, now);
  }

  /** Build DTOs from the caller's transaction-bound repositories, never a stale read. */
  private async toDTOsWithRepos(
    repos: LedgerRepositories,
    actor: WalletActor,
    bills: RecurringBillRecord[],
    now: Date,
  ): Promise<RecurringBillDTO[]> {
    const today = jakartaDateOnly(now);
    const periods = new Map<"SHARING" | "PERSONAL", MonthPeriod>();
    periods.set("SHARING", await this.periodFor(actor, "SHARING", now));
    periods.set("PERSONAL", await this.periodFor(actor, "PERSONAL", now));
    const paymentsByScope = new Map<"SHARING" | "PERSONAL", Map<string, RecurringBillPaymentRecord>>();
    for (const scope of ["SHARING", "PERSONAL"] as const) {
      const period = periods.get(scope)!;
      const payments = await repos.recurringBill.listActivePaymentsForPeriod(
        actor.householdId,
        period.budgetPeriodStart,
      );
      paymentsByScope.set(scope, new Map(payments.map((payment) => [payment.billId, payment])));
    }
    const refs = this.walletRefsWithRepos(repos, actor.householdId, bills);
    const resolvedRefs = await refs;
    return bills.map((bill) =>
      this.toDTO(
        bill,
        periods.get(bill.scope)!,
        paymentsByScope.get(bill.scope)?.get(bill.id) ?? null,
        resolvedRefs.get(bill.walletId) ?? null,
        today,
      ),
    );
  }

  private walletRefsWithRepos(
    repos: LedgerRepositories,
    householdId: string,
    bills: RecurringBillRecord[],
  ): Promise<Map<string, WalletRefDTO>> {
    return repos.wallet
      .findManyByIdsAnyWallet(
        householdId,
        bills.map((bill) => bill.walletId),
      )
      .then(
        (refs) =>
          new Map<string, WalletRefDTO>(
            refs.map((ref) => [ref.id, { id: ref.id, name: ref.name, scope: ref.scope }]),
          ),
      );
  }

  async list(actor: WalletActor, scopeFilter: BillScopeFilter = "all", now: Date = new Date()): Promise<RecurringBillDTO[]> {
    const bills = (await this.repos.recurringBill.listActiveForHousehold(actor.householdId)).filter(
      (bill) => this.canView(actor, bill),
    );
    const filtered = bills.filter((bill) => {
      if (scopeFilter === "shared") return bill.scope === "SHARING";
      if (scopeFilter === "personal") return bill.scope === "PERSONAL";
      return true;
    });
    return this.toDTOs(actor, filtered, now);
  }

  async create(actor: WalletActor, input: CreateRecurringBillInput): Promise<RecurringBillDTO> {
    if (input.scope === "SHARED" && actor.role !== "OWNER") {
      throw forbidden("ACCESS_DENIED", MANAGE_SHARED_DENIED);
    }
    if (!(MONEY_OUT_CATEGORIES as readonly string[]).includes(input.category)) {
      throw unprocessable({ category: ["Pilih kategori yang sesuai."] });
    }
    const scope = input.scope === "SHARED" ? "SHARING" : "PERSONAL";
    await this.validateWalletForScope(actor, scope, input.walletId);
    const created = await this.repos.recurringBill.create({
      householdId: actor.householdId,
      createdByUserId: actor.userId,
      scope,
      name: input.name,
      amountMinor: input.amountMinor,
      dueDay: input.dueDay,
      category: input.category,
      walletId: input.walletId,
      note: input.note ?? null,
      isActive: input.isActive ?? true,
    });
    const [dto] = await this.toDTOs(actor, [created], new Date());
    return dto!;
  }

  async update(
    actor: WalletActor,
    id: string,
    input: UpdateRecurringBillInput,
    now: Date = new Date(),
  ): Promise<RecurringBillDTO> {
    const bill = await this.repos.recurringBill.findById(actor.householdId, id);
    if (!bill || !this.canView(actor, bill)) throw notFound("Tagihan tidak ditemukan.");
    if (!this.canManage(actor, bill)) throw forbidden("ACCESS_DENIED", MANAGE_SHARED_DENIED);
    if (input.walletId && input.walletId !== bill.walletId) {
      await this.validateWalletForScope(actor, bill.scope, input.walletId);
    }
    if (input.category !== undefined && !(MONEY_OUT_CATEGORIES as readonly string[]).includes(input.category)) {
      throw unprocessable({ category: ["Pilih kategori yang sesuai."] });
    }
    const updated = await this.repos.recurringBill.update(actor.householdId, id, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.amountMinor !== undefined ? { amountMinor: input.amountMinor } : {}),
      ...(input.dueDay !== undefined ? { dueDay: input.dueDay } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.walletId !== undefined ? { walletId: input.walletId } : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    });
    if (!updated) throw notFound("Tagihan tidak ditemukan.");
    const [dto] = await this.toDTOs(actor, [updated], now);
    return dto!;
  }

  async remove(actor: WalletActor, id: string): Promise<void> {
    const bill = await this.repos.recurringBill.findById(actor.householdId, id);
    if (!bill || !this.canView(actor, bill)) throw notFound("Tagihan tidak ditemukan.");
    if (!this.canManage(actor, bill)) throw forbidden("ACCESS_DENIED", MANAGE_SHARED_DENIED);
    const deleted = await this.repos.recurringBill.softDelete(actor.householdId, id);
    if (!deleted) throw notFound("Tagihan tidak ditemukan.");
  }

  async pay(
    actor: WalletActor,
    id: string,
    idempotencyKey: string | undefined,
    now: Date = new Date(),
  ): Promise<ServiceResult> {
    const run = (repos: LedgerRepositories) => this.persistPay(repos, actor, id, now);
    if (idempotencyKey) {
      const hash = computeRequestHash("POST", `/api/bills/${id}/pay`, { billId: id });
      return this.idempotency.run(actor.userId, idempotencyKey, hash, run);
    }
    return this.transaction(run);
  }

  private async persistPay(
    repos: LedgerRepositories,
    actor: WalletActor,
    id: string,
    now: Date,
  ): Promise<ServiceResult> {
    const bill = await repos.recurringBill.findById(actor.householdId, id);
    if (!bill || !this.canView(actor, bill)) throw notFound("Tagihan tidak ditemukan.");
    const wallet = await repos.wallet.findById(actor, bill.walletId);
    if (!wallet) throw notFound("Dompet tidak ditemukan.");
    if (wallet.archivedAt) throw walletUnavailable();

    const period = await this.periodFor(actor, bill.scope, now);
    const existing = await repos.recurringBill.findActivePayment(bill.id, period.budgetPeriodStart);
    if (existing) {
      throw conflict("BILL_ALREADY_PAID", "Tagihan ini sudah ditandai lunas untuk periode ini.");
    }
    await repos.wallet.lockWallet(wallet.id);
    const row = await repos.transaction.create({
      householdId: actor.householdId,
      createdByUserId: actor.userId,
      type: "MONEY_OUT",
      amountMinor: bill.amountMinor,
      category: bill.category,
      merchant: null,
      note: `Tagihan rutin: ${bill.name}`,
      occurredAt: now,
      source: "MANUAL",
      walletId: wallet.id,
    });
    try {
      await repos.recurringBill.createPayment({
        billId: bill.id,
        householdId: actor.householdId,
        periodStart: period.budgetPeriodStart,
        transactionId: row.id,
        paidByUserId: actor.userId,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict("BILL_ALREADY_PAID", "Tagihan ini sudah ditandai lunas untuk periode ini.");
      }
      throw error;
    }
    const [dto] = await this.toDTOsWithRepos(repos, actor, [bill], now);
    const transaction: TransactionDTO = toTransactionDTO(row, {
      id: wallet.id,
      name: wallet.name,
      scope: wallet.scope,
    });
    return { status: 201, body: { bill: dto, transaction } };
  }

  async undoPay(actor: WalletActor, id: string, now: Date = new Date()): Promise<{ bill: RecurringBillDTO }> {
    return this.transaction(async (repos) => {
      const bill = await repos.recurringBill.findById(actor.householdId, id);
      if (!bill || !this.canView(actor, bill)) throw notFound("Tagihan tidak ditemukan.");
      const period = await this.periodFor(actor, bill.scope, now);
      const payment = await repos.recurringBill.findActivePayment(bill.id, period.budgetPeriodStart);
      if (!payment) throw notFound("Pembayaran tagihan periode ini tidak ditemukan.");
      await repos.recurringBill.markPaymentUndone(actor.householdId, payment.id);
      await repos.transaction.softDelete(actor, payment.transactionId, actor.userId);
      const [dto] = await this.toDTOsWithRepos(repos, actor, [bill], now);
      return { bill: dto! };
    });
  }

  /** Unpaid bills due within 7 days (including overdue ones in the current period). */
  async listUpcoming(actor: WalletActor, now: Date = new Date()): Promise<UpcomingBillDTO[]> {
    const bills = (await this.repos.recurringBill.listActiveForHousehold(actor.householdId)).filter(
      (bill) => this.canView(actor, bill),
    );
    if (bills.length === 0) return [];
    const today = jakartaDateOnly(now);
    const periods = new Map<"SHARING" | "PERSONAL", MonthPeriod>();
    periods.set("SHARING", await this.periodFor(actor, "SHARING", now));
    periods.set("PERSONAL", await this.periodFor(actor, "PERSONAL", now));
    const paymentsByScope = new Map<"SHARING" | "PERSONAL", Set<string>>();
    for (const scope of ["SHARING", "PERSONAL"] as const) {
      const payments = await this.repos.recurringBill.listActivePaymentsForPeriod(
        actor.householdId,
        periods.get(scope)!.budgetPeriodStart,
      );
      paymentsByScope.set(scope, new Set(payments.map((payment) => payment.billId)));
    }
    const refs = await this.walletRefs(actor.householdId, bills);
    const upcoming: UpcomingBillDTO[] = [];
    for (const bill of bills) {
      if (paymentsByScope.get(bill.scope)?.has(bill.id)) continue;
      const period = periods.get(bill.scope)!;
      const dueDate = dueDateInPeriod(period.periodStartDateOnly, period.periodEndDateOnly, bill.dueDay);
      if (!dueDate) continue;
      const daysUntilDue = daysBetweenDateOnly(today, dueDate);
      if (daysUntilDue > UPCOMING_WINDOW_DAYS) continue;
      upcoming.push({
        id: bill.id,
        scope: bill.scope,
        name: bill.name,
        amountMinor: bill.amountMinor,
        dueDay: bill.dueDay,
        category: bill.category,
        walletId: bill.walletId,
        wallet: refs.get(bill.walletId) ?? null,
        dueDate,
        daysUntilDue,
      });
    }
    return upcoming.sort((a, b) => {
      const left = `${a.dueDate}:${a.id}`;
      const right = `${b.dueDate}:${b.id}`;
      return left < right ? -1 : left > right ? 1 : 0;
    });
  }
}
