/*
  QuickTemplateService (Retention Phase 1 · Catat 1-ketuk).
  Templates are private per (household, user): only the owner can list, change,
  delete, or record them. Wallet access stays strict: a template may point only
  to the actor's own PERSONAL wallet or a SHARING wallet in the household.
*/

import { dateOnlyToNoonJakarta, jakartaDateOnly } from "../jakarta";
import { notFound, unprocessable, unprocessableCode, walletUnavailable } from "../errors";
import { MONEY_IN_CATEGORIES, MONEY_OUT_CATEGORIES } from "../contracts/transactions";
import type { CreateQuickTemplateInput, UpdateQuickTemplateInput } from "../contracts/retention";
import type {
  LedgerRepositories,
  QuickTemplateRecord,
  WalletActor,
  WalletRepository,
} from "../repositories/ledger";
import type { QuickTemplateDTO, TransactionDTO, WalletRefDTO } from "@/types/api";
import { computeRequestHash, IdempotencyService } from "./idempotency";
import { toTransactionDTO } from "./transaction";
import type { LedgerTransaction, ServiceResult } from "./types";

export const MAX_QUICK_TEMPLATES = 6;

type WalletLookup = Pick<WalletRepository, "findById" | "findManyByIdsAnyWallet">;

function validateCategory(type: "MONEY_IN" | "MONEY_OUT", category: string): void {
  const allowed = type === "MONEY_IN" ? MONEY_IN_CATEGORIES : MONEY_OUT_CATEGORIES;
  if (!(allowed as readonly string[]).includes(category)) {
    throw unprocessable({ category: ["Pilih kategori yang sesuai."] });
  }
}

async function requireUsableWallet(
  wallets: WalletLookup,
  actor: WalletActor,
  walletId: string,
) {
  const wallet = await wallets.findById(actor, walletId);
  if (!wallet) throw notFound("Dompet tidak ditemukan.");
  if (wallet.archivedAt) throw walletUnavailable();
  return wallet;
}

function toQuickTemplateDTO(row: QuickTemplateRecord, wallet: WalletRefDTO | null): QuickTemplateDTO {
  return {
    id: row.id,
    label: row.label,
    type: row.type,
    amountMinor: row.amountMinor,
    category: row.category,
    walletId: row.walletId,
    wallet,
    note: row.note,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class QuickTemplateService {
  constructor(
    private readonly repos: LedgerRepositories,
    private readonly transaction: LedgerTransaction,
    private readonly idempotency: IdempotencyService,
  ) {}

  private async toDTOs(householdId: string, rows: QuickTemplateRecord[]): Promise<QuickTemplateDTO[]> {
    const refs = await this.repos.wallet.findManyByIdsAnyWallet(
      householdId,
      rows.map((row) => row.walletId),
    );
    const map = new Map(refs.map((ref) => [ref.id, { id: ref.id, name: ref.name, scope: ref.scope }]));
    return rows.map((row) => toQuickTemplateDTO(row, map.get(row.walletId) ?? null));
  }

  async list(actor: WalletActor): Promise<QuickTemplateDTO[]> {
    const rows = await this.repos.quickTemplate.listActive(actor.householdId, actor.userId);
    return this.toDTOs(actor.householdId, rows);
  }

  async create(actor: WalletActor, input: CreateQuickTemplateInput): Promise<QuickTemplateDTO> {
    validateCategory(input.type, input.category);
    await requireUsableWallet(this.repos.wallet, actor, input.walletId);
    const count = await this.repos.quickTemplate.countActive(actor.householdId, actor.userId);
    if (count >= MAX_QUICK_TEMPLATES) {
      throw unprocessableCode(
        "TEMPLATE_LIMIT_REACHED",
        { label: [`Maksimal ${MAX_QUICK_TEMPLATES} tombol Catat 1-ketuk. Hapus salah satu dulu.`] },
        `Maksimal ${MAX_QUICK_TEMPLATES} tombol Catat 1-ketuk.`,
      );
    }
    const created = await this.repos.quickTemplate.create({
      householdId: actor.householdId,
      userId: actor.userId,
      label: input.label,
      type: input.type,
      amountMinor: input.amountMinor,
      category: input.category,
      walletId: input.walletId,
      note: input.note ?? null,
      sortOrder: input.sortOrder ?? count,
    });
    const [dto] = await this.toDTOs(actor.householdId, [created]);
    return dto!;
  }

  async update(actor: WalletActor, id: string, input: UpdateQuickTemplateInput): Promise<QuickTemplateDTO> {
    const existing = await this.repos.quickTemplate.findActive(actor.householdId, actor.userId, id);
    if (!existing) throw notFound("Tombol Catat 1-ketuk tidak ditemukan.");
    const nextType = input.type ?? existing.type;
    const nextCategory = input.category ?? existing.category;
    validateCategory(nextType, nextCategory);
    if (input.walletId && input.walletId !== existing.walletId) {
      await requireUsableWallet(this.repos.wallet, actor, input.walletId);
    }
    const updated = await this.repos.quickTemplate.update(actor.householdId, actor.userId, id, {
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.amountMinor !== undefined ? { amountMinor: input.amountMinor } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.walletId !== undefined ? { walletId: input.walletId } : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    });
    if (!updated) throw notFound("Tombol Catat 1-ketuk tidak ditemukan.");
    const [dto] = await this.toDTOs(actor.householdId, [updated]);
    return dto!;
  }

  async remove(actor: WalletActor, id: string): Promise<void> {
    const deleted = await this.repos.quickTemplate.softDelete(actor.householdId, actor.userId, id);
    if (!deleted) throw notFound("Tombol Catat 1-ketuk tidak ditemukan.");
  }

  /** One tap creates today's transaction; an idempotency key replays the same result. */
  async record(
    actor: WalletActor,
    id: string,
    idempotencyKey: string | undefined,
    now: Date = new Date(),
  ): Promise<ServiceResult> {
    const run = (repos: LedgerRepositories) => this.persistRecord(repos, actor, id, now);
    if (idempotencyKey) {
      const hash = computeRequestHash("POST", `/api/templates/${id}/record`, { templateId: id });
      return this.idempotency.run(actor.userId, idempotencyKey, hash, run);
    }
    return this.transaction(run);
  }

  private async persistRecord(
    repos: LedgerRepositories,
    actor: WalletActor,
    id: string,
    now: Date,
  ): Promise<ServiceResult> {
    const template = await repos.quickTemplate.findActive(actor.householdId, actor.userId, id);
    if (!template) throw notFound("Tombol Catat 1-ketuk tidak ditemukan.");
    const wallet = await requireUsableWallet(repos.wallet, actor, template.walletId);
    await repos.wallet.lockWallet(wallet.id);
    const row = await repos.transaction.create({
      householdId: actor.householdId,
      createdByUserId: actor.userId,
      type: template.type,
      amountMinor: template.amountMinor,
      category: template.category,
      merchant: template.label,
      note: template.note,
      occurredAt: dateOnlyToNoonJakarta(jakartaDateOnly(now)),
      source: "MANUAL",
      walletId: wallet.id,
    });
    const transaction: TransactionDTO = toTransactionDTO(row, {
      id: wallet.id,
      name: wallet.name,
      scope: wallet.scope,
    });
    return { status: 201, body: { transaction } };
  }
}
