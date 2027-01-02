/* Gmail sync engine (Fitur 9): pre-filter, extraction, routing, review, push, maintenance. */
/* All user queries are scoped by (householdId, userId); webhook/cron use verified identity. */

import type {
  GmailSyncItemDTO,
  GmailSyncResultDTO,
  TransactionDTO,
} from "@/types/api";
import { gmailParseExtractionSchema, type ConfirmGmailItemInput, type GmailItemsQueryInput } from "../contracts/gmail";
import { MONEY_OUT_CATEGORIES } from "../contracts/transactions";
import { conflict, notFound } from "../errors";
import { computeRowFingerprint } from "../imports/fingerprint";
import { dateOnlyToNoonJakarta } from "../jakarta";
import {
  htmlToText,
  GmailApiError,
  type GmailApiProvider,
  type GmailRawMessage,
} from "../providers/gmail";
import {
  extractGmailPdfText,
  type GmailSlipParserProvider,
} from "../providers/gmail-parser";
import type {
  GmailConnectionRecord,
  GmailRepository,
  GmailSyncItemRecord,
} from "../repositories/gmail";
import {
  detectBlacklistReason,
  detectCashWithdrawal,
  evaluateSlipCandidate,
  extractSenderDomain,
  isKnownInstitutionDomain,
  normalizeInstitutionKey,
} from "../gmail/email-filter";
import { resolveTargetWallet } from "../gmail/wallet-routing";
import {
  toGmailSyncItemDTO,
  toGmailWalletRuleDTO,
} from "../gmail/dto";
import { decryptSecret, encryptSecret } from "../crypto";
import { toTransactionDTO } from "./transaction";
import type { TransactionService } from "./transaction";
import type { NotificationService } from "./notifications";
import type { ServiceResult } from "./types";

const BATCH_LIMIT = 10;
const RECENT_LOOKBACK_QUERY = "newer_than:1d";
const CATCHUP_LOOKBACK_QUERY = "newer_than:2d";
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MIN_IMAGE_ATTACHMENT_BYTES = 8_000;
const ALLOWED_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const DAY_MS = 86_400_000;

export type GmailSyncActor = { userId: string; householdId: string };

type SyncCounters = {
  processed: number;
  autoSaved: number;
  needsReview: number;
  skipped: number;
  failed: number;
};

function emptyCounters(): SyncCounters {
  return { processed: 0, autoSaved: 0, needsReview: 0, skipped: 0, failed: 0 };
}

function isInvalidGrant(error: unknown): boolean {
  if (!(error instanceof GmailApiError)) return false;
  if (error.code.toLowerCase() === "invalid_grant") return true;
  if (error.statusCode === 400 && /invalid_grant/i.test(error.message)) return true;
  return false;
}

function getTransactionDTOs(result: ServiceResult): TransactionDTO[] {
  const body = result.body as { transactions?: TransactionDTO[] };
  const transactions = body.transactions ?? [];
  if (transactions.length === 0) throw new Error("Transaction creation returned no row.");
  return transactions;
}

function getTransactionDTO(result: ServiceResult): TransactionDTO {
  return getTransactionDTOs(result)[0]!;
}

export class GmailSyncService {
  constructor(
    private readonly repo: GmailRepository,
    private readonly transactions: TransactionService,
    private readonly notifications: NotificationService,
    private readonly gmailApi: GmailApiProvider,
    private readonly parser: GmailSlipParserProvider,
  ) {}

  private async markReauthRequired(connection: GmailConnectionRecord): Promise<void> {
    const updated = await this.repo.updateConnection(connection.id, {
      status: "REAUTH_REQUIRED",
      lastErrorCode: "GMAIL_REAUTH_REQUIRED",
    });
    if (!connection.reauthNotifiedAt) {
      await this.notifications.notifyGmailReauthRequired({
        userId: updated.userId,
        householdId: updated.householdId,
      });
      await this.repo.updateConnection(connection.id, { reauthNotifiedAt: new Date() });
    }
  }

  private async ensureAccessToken(
    connection: GmailConnectionRecord,
    forceRefresh = false,
  ): Promise<string | null> {
    try {
      if (!forceRefresh && connection.tokenExpiresAt.getTime() > Date.now() + 60_000) {
        return decryptSecret(connection.accessTokenEnc);
      }
      const refreshToken = decryptSecret(connection.refreshTokenEnc);
      const refreshed = await this.gmailApi.refreshAccessToken(refreshToken);
      await this.repo.updateConnection(connection.id, {
        accessTokenEnc: encryptSecret(refreshed.accessToken),
        tokenExpiresAt: refreshed.expiresAt,
        lastErrorCode: null,
      });
      return refreshed.accessToken;
    } catch (error) {
      if (isInvalidGrant(error)) {
        await this.markReauthRequired(connection);
        return null;
      }
      if (error instanceof GmailApiError && error.statusCode === 401) {
        await this.markReauthRequired(connection);
        return null;
      }
      console.error("[gmail-sync] token refresh failed", {
        connectionId: connection.id,
        status: error instanceof GmailApiError ? error.statusCode : null,
      });
      return null;
    }
  }

  private async fetchAttachmentContent(
    accessToken: string,
    message: GmailRawMessage,
  ): Promise<{ pdfText?: string; imageAttachment?: { bytes: Uint8Array; mimeType: string } }> {
    const attachments = message.attachments.filter(
      (attachment) => attachment.sizeBytes > 0 && attachment.sizeBytes <= MAX_ATTACHMENT_BYTES,
    );
    const pdf = attachments.find(
      (attachment) =>
        attachment.mimeType === "application/pdf" ||
        attachment.filename.toLowerCase().endsWith(".pdf"),
    );
    const image = attachments.find(
      (attachment) =>
        ALLOWED_IMAGE_MIME_TYPES.has(attachment.mimeType.toLowerCase()) &&
        attachment.sizeBytes >= MIN_IMAGE_ATTACHMENT_BYTES,
    );

    let pdfText: string | undefined;
    let imageAttachment: { bytes: Uint8Array; mimeType: string } | undefined;
    if (pdf) {
      try {
        const bytes = await this.gmailApi.getAttachment(accessToken, message.id, pdf.attachmentId);
        const text = await extractGmailPdfText(bytes);
        if (text.trim()) pdfText = text;
      } catch (error) {
        console.warn("[gmail-sync] pdf attachment skipped", {
          status: error instanceof GmailApiError ? error.statusCode : null,
        });
      }
    }
    if (image) {
      try {
        const bytes = await this.gmailApi.getAttachment(accessToken, message.id, image.attachmentId);
        if (bytes.byteLength > 0 && bytes.byteLength <= MAX_ATTACHMENT_BYTES) {
          imageAttachment = { bytes, mimeType: image.mimeType };
        }
      } catch (error) {
        console.warn("[gmail-sync] image attachment skipped", {
          status: error instanceof GmailApiError ? error.statusCode : null,
        });
      }
    }
    return { ...(pdfText ? { pdfText } : {}), ...(imageAttachment ? { imageAttachment } : {}) };
  }

  private async saveSyncItem(
    existing: GmailSyncItemRecord | null,
    data: Parameters<GmailRepository["createSyncItem"]>[0],
  ): Promise<GmailSyncItemRecord> {
    if (!existing) return this.repo.createSyncItem(data);
    const updated = await this.repo.updateSyncItem(data.householdId, data.userId, existing.id, {
      sender: data.sender,
      subject: data.subject,
      status: data.status,
      extractedJson: data.extractedJson,
      detectedInstitutionKey: data.detectedInstitutionKey,
      detectedAccountLast4: data.detectedAccountLast4,
      resolvedWalletId: data.resolvedWalletId,
      routingReason: data.routingReason,
      confidence: data.confidence,
      sourceFingerprint: data.sourceFingerprint,
      transactionId: data.transactionId,
      duplicateOfTransactionId: data.duplicateOfTransactionId,
      errorCode: data.errorCode,
    });
    if (!updated) throw notFound("Slip Gmail tidak ditemukan.");
    return updated;
  }

  private async processMessage(
    connection: GmailConnectionRecord,
    accessToken: string,
    messageId: string,
    counters: SyncCounters,
  ): Promise<void> {
    const existing = await this.repo.findSyncItemByMessageId(connection.id, messageId);
    if (existing && existing.status !== "FAILED") return;
    const actor = { userId: connection.userId, householdId: connection.householdId };

    let message: GmailRawMessage;
    try {
      message = await this.gmailApi.getMessage(accessToken, messageId);
    } catch (error) {
      if (error instanceof GmailApiError && error.statusCode === 404) return;
      throw error;
    }

    counters.processed += 1;
    const receivedAt = message.internalDate;
    const baseItem = {
      connectionId: connection.id,
      householdId: connection.householdId,
      userId: connection.userId,
      gmailMessageId: message.id,
      gmailThreadId: message.threadId,
      receivedAt,
      sender: message.from.slice(0, 255),
      subject: message.subject.slice(0, 255),
    };

    const candidate = evaluateSlipCandidate({
      sender: message.from,
      subject: message.subject,
      snippet: message.snippet || message.bodyText.slice(0, 500),
      bodyText: message.bodyText,
    });

    if (!candidate.isCandidate) {
      /* Never persist raw subject/sender of filtered (OTP/login/promo) emails. */
      await this.saveSyncItem(existing, {
        ...baseItem,
        sender: (candidate.senderDomain ?? "tidak diketahui").slice(0, 255),
        subject: "Email disaring",
        status: "SKIPPED",
        extractedJson: null,
        detectedInstitutionKey: null,
        detectedAccountLast4: null,
        resolvedWalletId: null,
        routingReason: null,
        confidence: null,
        sourceFingerprint: null,
        transactionId: null,
        duplicateOfTransactionId: null,
        errorCode: candidate.reason,
      });
      counters.skipped += 1;
      return;
    }

    const attachmentContent = await this.fetchAttachmentContent(accessToken, message);
    const pdfBlacklistReason = attachmentContent.pdfText
      ? detectBlacklistReason(attachmentContent.pdfText)
      : null;
    if (pdfBlacklistReason) {
      await this.saveSyncItem(existing, {
        ...baseItem,
        sender: (candidate.senderDomain ?? "tidak diketahui").slice(0, 255),
        subject: "Email disaring",
        status: "SKIPPED",
        extractedJson: null,
        detectedInstitutionKey: null,
        detectedAccountLast4: null,
        resolvedWalletId: null,
        routingReason: null,
        confidence: null,
        sourceFingerprint: null,
        transactionId: null,
        duplicateOfTransactionId: null,
        errorCode: pdfBlacklistReason,
      });
      counters.skipped += 1;
      return;
    }
    const parsed = await this.parser.parse({
      sender: message.from,
      subject: message.subject,
      receivedAt,
      plainText: message.bodyText || htmlToText(message.snippet),
      ...attachmentContent,
    });

    if (!parsed.ok) {
      await this.saveSyncItem(existing, {
        ...baseItem,
        sender: (candidate.senderDomain ?? "tidak diketahui").slice(0, 255),
        subject: "Gagal membaca slip",
        status: "FAILED",
        extractedJson: null,
        detectedInstitutionKey: candidate.guessedInstitutionKey,
        detectedAccountLast4: null,
        resolvedWalletId: null,
        routingReason: null,
        confidence: null,
        sourceFingerprint: null,
        transactionId: null,
        duplicateOfTransactionId: null,
        errorCode: parsed.errorCode,
      });
      counters.failed += 1;
      return;
    }

    const extraction = parsed.extraction;
    if (!extraction.isFinancialSlip) {
      await this.saveSyncItem(existing, {
        ...baseItem,
        sender: (candidate.senderDomain ?? "tidak diketahui").slice(0, 255),
        subject: "Bukan slip transaksi",
        status: "SKIPPED",
        extractedJson: null,
        detectedInstitutionKey: candidate.guessedInstitutionKey,
        detectedAccountLast4: extraction.accountLast4 ?? null,
        resolvedWalletId: null,
        routingReason: null,
        confidence: extraction.confidence,
        sourceFingerprint: null,
        transactionId: null,
        duplicateOfTransactionId: null,
        errorCode: "NOT_FINANCIAL_SLIP",
      });
      counters.skipped += 1;
      return;
    }

    /* extractGmailExtractionSchema guarantees these fields when isFinancialSlip=true. */
    const isCashWithdrawal =
      Boolean(extraction.isCashWithdrawal) ||
      detectCashWithdrawal(
        [
          message.subject,
          message.bodyText || message.snippet,
          extraction.merchant ?? "",
          attachmentContent.pdfText ?? "",
        ].join("\n"),
      );
    let type = extraction.type!;
    let category = extraction.category!;
    if (isCashWithdrawal) {
      type = "MONEY_OUT";
      if (!(MONEY_OUT_CATEGORIES as readonly string[]).includes(category)) category = "other";
    }
    const amountMinor = extraction.amountMinor!;
    const occurredAt = extraction.occurredAt!;
    const currencyCode = extraction.currencyCode!;
    const institutionKey = normalizeInstitutionKey(
      extraction.sourceInstitution || candidate.guessedInstitutionKey || "",
    ) || null;
    const accountLast4 = extraction.accountLast4 ?? null;
    const senderDomain = candidate.senderDomain ?? extractSenderDomain(message.from);

    const [rules, wallets] = await Promise.all([
      this.repo.listWalletRulesByUser(connection.householdId, connection.userId),
      this.repo.listRoutingWallets(connection.householdId, connection.userId),
    ]);
    const activeWallets = wallets.filter((wallet) => wallet.archivedAt === null);
    const routing = resolveTargetWallet({
      rules: rules.map((rule) => ({
        id: rule.id,
        institutionKey: rule.institutionKey,
        senderDomain: rule.senderDomain,
        accountLast4: rule.accountLast4,
        targetWalletId: rule.targetWalletId,
      })),
      activeWallets,
      institutionKey,
      senderDomain,
      accountLast4,
      fallbackWalletId: connection.fallbackWalletId,
      useFallbackWallet: connection.useFallbackWallet,
    });

    const confidence = extraction.confidence;
    const sourceFingerprint = computeRowFingerprint({
      walletId: routing.walletId ?? "unrouted",
      date: occurredAt,
      amountMinor,
      type,
      description: [extraction.merchant, extraction.sourceInstitution].filter(Boolean).join(" "),
      sourceOrdinal: 0,
    });

    let status: "AUTO_SAVED" | "NEEDS_REVIEW" | "DUPLICATE" = "NEEDS_REVIEW";
    let duplicateOfTransactionId: string | null = null;
    /* Auto-save requires a curated bank/e-wallet sender domain; lookalikes go to review. */
    const autoSaveEligible =
      connection.autoSaveEnabled &&
      routing.walletId !== null &&
      currencyCode === "IDR" &&
      confidence >= connection.autoSaveMinConfidence &&
      isKnownInstitutionDomain(senderDomain) &&
      !isCashWithdrawal;

    let duplicate: { id: string } | null = null;
    if (routing.walletId && currencyCode === "IDR") {
      const noon = dateOnlyToNoonJakarta(occurredAt);
      duplicate = await this.repo.findDuplicateTransaction(
        connection.householdId,
        routing.walletId,
        {
          amountMinor,
          type,
          from: new Date(noon.getTime() - DAY_MS),
          to: new Date(noon.getTime() + DAY_MS),
        },
      );
    }
    if (duplicate) {
      status = "DUPLICATE";
      duplicateOfTransactionId = duplicate.id;
    } else if (autoSaveEligible && routing.walletId) {
      const wallet = activeWallets.find((item) => item.id === routing.walletId);
      if (wallet && !wallet.archivedAt) {
        status = "AUTO_SAVED";
      }
    }

    /* `notes` is an unnecessary free-text sink for prompt injection; never persist it. */
    const storedExtraction = { ...extraction, type, category, isCashWithdrawal, notes: null };
    const sharedFields = {
      extractedJson: storedExtraction,
      detectedInstitutionKey: institutionKey,
      detectedAccountLast4: accountLast4,
      resolvedWalletId: routing.walletId,
      routingReason: routing.reason,
      confidence,
      sourceFingerprint,
      duplicateOfTransactionId,
      errorCode: null,
    };

    let transactionId: string | null = null;
    let autoSaveError: string | null = null;
    let walletName = routing.walletId
      ? activeWallets.find((wallet) => wallet.id === routing.walletId)?.name ?? "Dompet"
      : "Dompet";

    if (status === "AUTO_SAVED" && routing.walletId) {
      try {
        const result = await this.transactions.createFromGmail(
          actor,
          {
            type,
            amountMinor,
            category,
            occurredAt,
            merchant: extraction.merchant ?? null,
            note: null,
            walletId: routing.walletId,
          },
          `gmail-auto:${connection.id}:${messageId}`,
        );
        const tx = getTransactionDTO(result);
        transactionId = tx.id;
        walletName = tx.wallet?.name ?? walletName;
      } catch (error) {
        console.error("[gmail-sync] auto-save failed", {
          connectionId: connection.id,
          messageId,
          code: error instanceof Error && "code" in error ? (error as { code?: string }).code : null,
        });
        status = "NEEDS_REVIEW";
        autoSaveError = "GMAIL_AUTO_SAVE_FAILED";
      }
    }

    const item = await this.saveSyncItem(existing, {
      ...baseItem,
      status,
      ...sharedFields,
      errorCode: autoSaveError,
      transactionId,
    });

    if (status === "AUTO_SAVED" && transactionId) {
      counters.autoSaved += 1;
      await this.notifications.notifyGmailAutoSaved(actor, {
        transactionId,
        amountMinor,
        merchant: extraction.merchant ?? null,
        walletName,
        type,
      });
    } else {
      counters.needsReview += 1;
      await this.notifications.notifyGmailNeedsReview(actor, {
        itemId: item.id,
        amountMinor,
        institution: extraction.sourceInstitution ?? institutionKey,
        currencyCode,
      });
    }
  }

  private async processMessageBatch(
    connection: GmailConnectionRecord,
    messageIds: string[],
    counters: SyncCounters,
  ): Promise<void> {
    if (messageIds.length === 0) return;
    let accessToken = await this.ensureAccessToken(connection);
    if (!accessToken) return;

    for (const messageId of messageIds) {
      const existing = await this.repo.findSyncItemByMessageId(connection.id, messageId);
      if (existing && existing.status !== "FAILED") continue;
      try {
        await this.processMessage(connection, accessToken, messageId, counters);
      } catch (error) {
        if (error instanceof GmailApiError && error.statusCode === 401) {
          accessToken = await this.ensureAccessToken(connection, true);
          if (!accessToken) return;
          try {
            await this.processMessage(connection, accessToken, messageId, counters);
            continue;
          } catch (retryError) {
            error = retryError;
          }
        }
        console.error("[gmail-sync] message failed", {
          connectionId: connection.id,
          messageId,
          status: error instanceof GmailApiError ? error.statusCode : null,
        });
        counters.failed += 1;
      }
    }
  }

  private async filterUnprocessed(connectionId: string, messageIds: string[]): Promise<string[]> {
    const unprocessed: string[] = [];
    for (const messageId of [...new Set(messageIds)]) {
      const existing = await this.repo.findSyncItemByMessageId(connectionId, messageId);
      if (!existing || existing.status === "FAILED") unprocessed.push(messageId);
    }
    return unprocessed;
  }

  private async listRecentWithRefresh(
    connection: GmailConnectionRecord,
    query: string,
  ): Promise<{ accessToken: string; messageIds: string[] } | null> {
    let accessToken = await this.ensureAccessToken(connection);
    if (!accessToken) return null;
    try {
      const messageIds = await this.gmailApi.listRecentMessages(accessToken, query, 25);
      return { accessToken, messageIds };
    } catch (error) {
      if (error instanceof GmailApiError && error.statusCode === 401) {
        accessToken = await this.ensureAccessToken(connection, true);
        if (!accessToken) return null;
        try {
          const messageIds = await this.gmailApi.listRecentMessages(accessToken, query, 25);
          return { accessToken, messageIds };
        } catch (retryError) {
          console.error("[gmail-sync] recent list failed", {
            connectionId: connection.id,
            status: retryError instanceof GmailApiError ? retryError.statusCode : null,
          });
          return null;
        }
      }
      console.error("[gmail-sync] recent list failed", {
        connectionId: connection.id,
        status: error instanceof GmailApiError ? error.statusCode : null,
      });
      return null;
    }
  }

  async syncFromWebhook(emailAddress: string, incomingHistoryId: string): Promise<GmailSyncResultDTO> {
    const counters = emptyCounters();
    const connections = await this.repo.findActiveConnectionsByEmail(emailAddress.toLowerCase());
    for (const connection of connections) {
      if (connection.status !== "ACTIVE") continue;
      if (!(await this.repo.isApprovedMember(connection.householdId, connection.userId))) continue;
      if (!connection.lastHistoryId) {
        await this.repo.updateConnection(connection.id, { lastHistoryId: incomingHistoryId });
        continue;
      }

      let accessToken = await this.ensureAccessToken(connection);
      if (!accessToken) continue;
      let messageIds: string[] = [];
      let latestHistoryId = incomingHistoryId;
      try {
        const history = await this.gmailApi.listHistoryMessages(
          accessToken,
          connection.lastHistoryId,
        );
        messageIds = history.messageIds;
        latestHistoryId = history.latestHistoryId;
      } catch (error) {
        if (error instanceof GmailApiError && error.statusCode === 401) {
          accessToken = await this.ensureAccessToken(connection, true);
          if (!accessToken) continue;
          try {
            const history = await this.gmailApi.listHistoryMessages(
              accessToken,
              connection.lastHistoryId,
            );
            messageIds = history.messageIds;
            latestHistoryId = history.latestHistoryId;
          } catch (retryError) {
            console.error("[gmail-sync] history failed", {
              connectionId: connection.id,
              status: retryError instanceof GmailApiError ? retryError.statusCode : null,
            });
            continue;
          }
        } else if (error instanceof GmailApiError && error.statusCode === 404) {
          /* Cursor too old for Gmail history: catch up recent inbox instead. */
          const recent = await this.listRecentWithRefresh(connection, CATCHUP_LOOKBACK_QUERY);
          if (!recent) continue;
          messageIds = recent.messageIds;
          latestHistoryId = incomingHistoryId;
        } else {
          console.error("[gmail-sync] history failed", {
            connectionId: connection.id,
            status: error instanceof GmailApiError ? error.statusCode : null,
          });
          continue;
        }
      }

      const unprocessed = await this.filterUnprocessed(connection.id, messageIds);
      const batch = unprocessed.slice(0, BATCH_LIMIT);
      await this.processMessageBatch(connection, batch, counters);
      if (unprocessed.length <= BATCH_LIMIT) {
        await this.repo.updateConnection(connection.id, {
          lastHistoryId: latestHistoryId,
          lastSyncedAt: new Date(),
          lastErrorCode: null,
        });
      } else {
        await this.repo.updateConnection(connection.id, { lastSyncedAt: new Date() });
      }
    }
    return counters;
  }

  async syncManual(
    actor: GmailSyncActor,
    connectionId?: string,
  ): Promise<GmailSyncResultDTO> {
    const connections = await this.repo.listConnectionsByUser(actor.householdId, actor.userId);
    let eligible: GmailConnectionRecord[];
    if (connectionId) {
      const connection = connections.find((item) => item.id === connectionId);
      if (!connection || connection.status === "DISCONNECTED") {
        throw notFound("Akun Gmail tidak ditemukan.");
      }
      if (connection.status === "REAUTH_REQUIRED") {
        throw conflict(
          "GMAIL_REAUTH_REQUIRED",
          "Izin Gmail ini sudah berakhir. Hubungkan ulang akun Gmail terlebih dahulu.",
        );
      }
      eligible = [connection];
    } else {
      eligible = connections.filter((connection) => connection.status === "ACTIVE");
    }

    const counters = emptyCounters();
    for (const connection of eligible) {
      if (!(await this.repo.isApprovedMember(connection.householdId, connection.userId))) continue;
      const recent = await this.listRecentWithRefresh(connection, RECENT_LOOKBACK_QUERY);
      if (!recent) continue;
      const unprocessed = await this.filterUnprocessed(connection.id, recent.messageIds);
      await this.processMessageBatch(connection, unprocessed.slice(0, BATCH_LIMIT), counters);
      await this.repo.updateConnection(connection.id, {
        lastSyncedAt: new Date(),
        lastErrorCode: null,
      });
    }
    return counters;
  }

  async listItems(actor: GmailSyncActor, query: GmailItemsQueryInput): Promise<GmailSyncItemDTO[]> {
    const [items, rules, wallets] = await Promise.all([
      this.repo.listSyncItemsByUser(actor.householdId, actor.userId, {
        ...(query.status ? { status: query.status } : {}),
        limit: query.limit,
      }),
      this.repo.listWalletRulesByUser(actor.householdId, actor.userId),
      this.repo.listRoutingWallets(actor.householdId, actor.userId),
    ]);
    const activeWallets = wallets.filter((wallet) => wallet.archivedAt === null);
    return items.map((item) => {
      const parsed = gmailParseExtractionSchema.safeParse(item.extractedJson);
      const senderDomain = extractSenderDomain(item.sender);
      const routing = resolveTargetWallet({
        rules: rules.map((rule) => ({
          id: rule.id,
          institutionKey: rule.institutionKey,
          senderDomain: rule.senderDomain,
          accountLast4: rule.accountLast4,
          targetWalletId: rule.targetWalletId,
        })),
        activeWallets,
        institutionKey:
          item.detectedInstitutionKey ??
          (parsed.success ? parsed.data.sourceInstitution ?? null : null),
        senderDomain,
        accountLast4:
          item.detectedAccountLast4 ??
          (parsed.success ? parsed.data.accountLast4 ?? null : null),
        fallbackWalletId: null,
        useFallbackWallet: false,
      });
      return toGmailSyncItemDTO(
        item,
        routing.reason === "AMBIGUOUS_MULTIPLE_WALLETS" ? routing.candidateWalletIds : [],
      );
    });
  }

  async confirmItem(
    actor: GmailSyncActor,
    itemId: string,
    input: ConfirmGmailItemInput,
  ): Promise<ServiceResult> {
    const item = await this.repo.findSyncItemById(actor.householdId, actor.userId, itemId);
    if (!item) throw notFound("Slip Gmail tidak ditemukan.");

    if (item.status === "CONFIRMED") {
      if (!item.transactionId) {
        throw conflict("GMAIL_ITEM_NOT_REVIEWABLE", "Slip ini sudah dikonfirmasi.");
      }
      const existing = await this.repo.findTransactionById(actor.householdId, item.transactionId);
      if (!existing) {
        throw conflict("GMAIL_ITEM_NOT_REVIEWABLE", "Transaksi slip ini sudah tidak tersedia.");
      }
      const wallet = await this.repo.findAccessibleWallet(
        actor.householdId,
        actor.userId,
        existing.walletId,
      );
      const walletRef = wallet ? { id: wallet.id, name: wallet.name, scope: wallet.scope } : null;
      return {
        status: 200,
        body: {
          transaction: toTransactionDTO(existing, walletRef),
          item: toGmailSyncItemDTO(item),
        },
      };
    }

    if (item.status !== "NEEDS_REVIEW" && item.status !== "DUPLICATE") {
      throw conflict(
        "GMAIL_ITEM_NOT_REVIEWABLE",
        "Slip ini sudah tidak menunggu konfirmasi.",
      );
    }

    const result = await this.transactions.createFromGmail(
      actor,
      input.type === "TRANSFER"
        ? {
            type: "TRANSFER",
            amountMinor: input.amountMinor,
            occurredAt: input.occurredAt,
            merchant: input.merchant ?? null,
            note: input.note ?? null,
            fromWalletId: input.fromWalletId,
            toWalletId: input.toWalletId,
          }
        : {
            type: input.type,
            amountMinor: input.amountMinor,
            category: input.category,
            occurredAt: input.occurredAt,
            merchant: input.merchant ?? null,
            note: input.note ?? null,
            walletId: input.walletId,
          },
      `gmail-confirm:${item.id}`,
    );
    const transactions = getTransactionDTOs(result);
    const transaction = transactions[0]!;

    const updated = await this.repo.updateSyncItem(actor.householdId, actor.userId, item.id, {
      status: "CONFIRMED",
      transactionId: transaction.id,
      ...(input.type === "TRANSFER" ? {} : { resolvedWalletId: input.walletId }),
    });
    if (!updated) throw notFound("Slip Gmail tidak ditemukan.");

    let createdRule: ReturnType<typeof toGmailWalletRuleDTO> | undefined;
    if (input.type !== "TRANSFER" && input.rememberWalletRule) {
      const parsed = gmailParseExtractionSchema.safeParse(item.extractedJson);
      const senderDomain = extractSenderDomain(item.sender);
      const sourceInstitution =
        item.detectedInstitutionKey ??
        (parsed.success ? parsed.data.sourceInstitution ?? null : null);
      const rawInstitution = sourceInstitution ?? senderDomain ?? "lainnya";
      const institutionKey = normalizeInstitutionKey(rawInstitution) || "lainnya";
      const accountLast4 =
        item.detectedAccountLast4 ??
        (parsed.success ? parsed.data.accountLast4 ?? null : null);
      const rule = await this.repo.upsertWalletRule(actor.householdId, actor.userId, {
        institutionKey,
        senderDomain,
        accountLast4,
        targetWalletId: input.walletId,
      });
      createdRule = toGmailWalletRuleDTO(rule);
    }

    return {
      status: 201,
      body: {
        transaction,
        ...(input.type === "TRANSFER" ? { transactions } : {}),
        item: toGmailSyncItemDTO(updated),
        ...(createdRule ? { createdRule } : {}),
      },
    };
  }

  async skipItem(actor: GmailSyncActor, itemId: string): Promise<ServiceResult> {
    const item = await this.repo.findSyncItemById(actor.householdId, actor.userId, itemId);
    if (!item) throw notFound("Slip Gmail tidak ditemukan.");
    if (item.status === "SKIPPED") {
      return { status: 200, body: { item: toGmailSyncItemDTO(item) } };
    }
    if (item.status !== "NEEDS_REVIEW" && item.status !== "DUPLICATE" && item.status !== "FAILED") {
      throw conflict("GMAIL_ITEM_NOT_REVIEWABLE", "Slip ini tidak bisa diabaikan.");
    }
    const updated = await this.repo.updateSyncItem(actor.householdId, actor.userId, item.id, {
      status: "SKIPPED",
    });
    if (!updated) throw notFound("Slip Gmail tidak ditemukan.");
    return { status: 200, body: { item: toGmailSyncItemDTO(updated) } };
  }

  async runDailyMaintenance(): Promise<{ renewed: number; synced: number; purged: number }> {
    const now = new Date();
    let renewed = 0;
    let synced = 0;

    const expiring = await this.repo.listExpiringWatches(new Date(now.getTime() + 48 * 3_600_000));
    for (const connection of expiring) {
      if (!(await this.repo.isApprovedMember(connection.householdId, connection.userId))) continue;
      const accessToken = await this.ensureAccessToken(connection);
      if (!accessToken) continue;
      const topicName = process.env.GMAIL_PUBSUB_TOPIC;
      if (!topicName) continue;
      try {
        const watch = await this.gmailApi.watchInbox(accessToken, topicName);
        await this.repo.updateConnection(connection.id, {
          watchExpiration: watch.expiration,
          lastHistoryId: connection.lastHistoryId ?? watch.historyId,
          lastErrorCode: null,
        });
        renewed += 1;
      } catch (error) {
        console.error("[gmail-sync] watch renewal failed", {
          connectionId: connection.id,
          status: error instanceof GmailApiError ? error.statusCode : null,
        });
        await this.repo.updateConnection(connection.id, { lastErrorCode: "GMAIL_WATCH_FAILED" });
      }
    }

    const activeConnections = await this.repo.listActiveConnections();
    for (const connection of activeConnections) {
      if (!(await this.repo.isApprovedMember(connection.householdId, connection.userId))) continue;
      const recent = await this.listRecentWithRefresh(connection, CATCHUP_LOOKBACK_QUERY);
      if (!recent) continue;
      const unprocessed = await this.filterUnprocessed(connection.id, recent.messageIds);
      const counters = emptyCounters();
      await this.processMessageBatch(connection, unprocessed.slice(0, BATCH_LIMIT), counters);
      synced += counters.processed;
      await this.repo.updateConnection(connection.id, { lastSyncedAt: new Date() });
    }

    const purged = await this.repo.purgeOldSyncItems(new Date(now.getTime() - 90 * DAY_MS));
    return { renewed, synced, purged };
  }
}
