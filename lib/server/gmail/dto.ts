import type {
  GmailConnectionDTO,
  GmailExtractedDTO,
  GmailSyncItemDTO,
  GmailWalletRuleDTO,
} from "@/types/api";
import { gmailParseExtractionSchema } from "../contracts/gmail";
import type {
  GmailConnectionRecord,
  GmailSyncItemRecord,
  GmailWalletRuleRecord,
} from "../repositories/gmail";

export function toGmailConnectionDTO(row: GmailConnectionRecord): GmailConnectionDTO {
  return {
    id: row.id,
    gmailEmail: row.gmailEmail,
    status: row.status,
    fallbackWalletId: row.fallbackWalletId,
    useFallbackWallet: row.useFallbackWallet,
    autoSaveEnabled: row.autoSaveEnabled,
    autoSaveMinConfidence: row.autoSaveMinConfidence,
    lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
    lastErrorCode: row.lastErrorCode,
    watchExpiration: row.watchExpiration ? row.watchExpiration.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toGmailWalletRuleDTO(row: GmailWalletRuleRecord): GmailWalletRuleDTO {
  return {
    id: row.id,
    institutionKey: row.institutionKey,
    senderDomain: row.senderDomain,
    accountLast4: row.accountLast4,
    targetWalletId: row.targetWalletId,
    targetWallet:
      row.targetWalletName && row.targetWalletScope
        ? { id: row.targetWalletId, name: row.targetWalletName, scope: row.targetWalletScope }
        : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function extractedDTO(value: unknown): GmailExtractedDTO | null {
  const parsed = gmailParseExtractionSchema.safeParse(value);
  if (!parsed.success) return null;
  const data = parsed.data;
  return {
    isFinancialSlip: data.isFinancialSlip,
    type: data.type ?? null,
    amountMinor: data.amountMinor ?? null,
    currencyCode: data.currencyCode ?? null,
    occurredAt: data.occurredAt ?? null,
    category: data.category ?? null,
    sourceInstitution: data.sourceInstitution ?? null,
    accountLast4: data.accountLast4 ?? null,
    merchant: data.merchant ?? null,
    isCashWithdrawal: data.isCashWithdrawal ?? false,
    confidence: data.confidence,
    notes: data.notes ?? null,
  };
}

export function toGmailSyncItemDTO(
  row: GmailSyncItemRecord,
  candidateWalletIds: string[] = [],
): GmailSyncItemDTO {
  return {
    id: row.id,
    connectionId: row.connectionId,
    gmailMessageId: row.gmailMessageId,
    gmailThreadId: row.gmailThreadId,
    receivedAt: row.receivedAt.toISOString(),
    sender: row.sender,
    subject: row.subject,
    status: row.status,
    extracted: extractedDTO(row.extractedJson),
    detectedInstitutionKey: row.detectedInstitutionKey,
    detectedAccountLast4: row.detectedAccountLast4,
    resolvedWalletId: row.resolvedWalletId,
    routingReason: row.routingReason,
    confidence: row.confidence,
    transactionId: row.transactionId,
    duplicateOfTransactionId: row.duplicateOfTransactionId,
    errorCode: row.errorCode,
    candidateWalletIds,
    createdAt: row.createdAt.toISOString(),
  };
}
