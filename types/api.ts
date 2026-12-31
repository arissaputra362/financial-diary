/*
  Shared API response types (camelCase DTOs, ADR-006). This module is pure types
  (no runtime import of server code) so both route handlers and client
  components can consume the same contract. Money fields retain the `Minor`
  suffix for API compatibility and are rupiah values with up to two decimals.
*/

export type TransactionType = "MONEY_IN" | "MONEY_OUT" | "TRANSFER";
export type TransactionSource = "MANUAL" | "OCR" | "IMPORT" | "GMAIL" | "ADJUSTMENT";

/* ── Wallets (T-009 / F6) ──────────────────────────────────────────── */

export type WalletScope = "PERSONAL" | "SHARING";

/* ── Institutions (T-011 / F6 extension) ───────────────────────────── */

export type InstitutionKind = "OFFICIAL" | "CUSTOM";

export type BankInstitutionDTO = {
  id: string;
  name: string;
};

export type UserCustomInstitutionDTO = {
  id: string;
  name: string;
  archivedAt: string | null;
  createdAt: string;
};

export type InstitutionListDTO = {
  official: BankInstitutionDTO[];
  /** Caller's active private entries. Archived entries are separate. */
  custom: UserCustomInstitutionDTO[];
  /**
   * Caller's own archived private entries (A-54). Additive field so the picker
   * can offer the Aktif/Arsip view without exposing any other user's list.
   */
  archivedCustom: UserCustomInstitutionDTO[];
};

/**
 * Wallet metadata label. `id` is null for a custom entry viewed by someone who
 * does not own it (A-56); `name` remains visible on an authorized wallet.
 */
export type WalletInstitutionDTO = {
  kind: InstitutionKind;
  id: string | null;
  name: string;
};

/** Card-safe projection: never carries a private custom id. */
export type WalletInstitutionSummaryDTO = {
  kind: InstitutionKind;
  name: string;
};

export type WalletCreatorDTO = { id: string; displayName: string };

/** Lean wallet reference embedded in a transaction DTO (A-39/A-49). */
export type WalletRefDTO = { id: string; name: string; scope: WalletScope };

export type WalletDTO = {
  id: string;
  name: string;
  purpose: string | null;
  scope: WalletScope;
  openingBalanceMinor: number;
  balanceMinor: number;
  archivedAt: string | null;
  /** Exposed for SHARING only; PERSONAL never shows the creator (A-49). */
  createdBy: WalletCreatorDTO | null;
  canEdit: boolean;
  canArchive: boolean;
  canRestore: boolean;
  /** True once any transaction row references the wallet (A-42/C-21). */
  openingBalanceLocked: boolean;
  /** Optional bank/provider label; null = manual (T-011). */
  institution: WalletInstitutionDTO | null;
  createdAt: string;
  updatedAt: string;
};

export type WalletCardDTO = {
  id: string;
  name: string;
  purpose: string | null;
  scope: WalletScope;
  balanceMinor: number;
  archivedAt: string | null;
  canEdit: boolean;
  canArchive: boolean;
  canRestore: boolean;
  /** Card-safe label (no private custom id); null = manual. */
  institution: WalletInstitutionSummaryDTO | null;
};

export type WalletListDTO = {
  wallets: WalletDTO[];
};

export type TransactionDTO = {
  id: string;
  type: TransactionType;
  amountMinor: number;
  currencyCode: string;
  category: string | null;
  merchant: string | null;
  note: string | null;
  /** ISO 8601 UTC instant. */
  occurredAt: string;
  /** Null on a redacted cross-scope generic row (A-39); otherwise MANUAL/OCR/IMPORT. */
  source: TransactionSource | null;
  receiptId: string | null;
  transferGroupId: string | null;
  adjustmentBatchId: string | null;
  excludeFromBudget: boolean;
  /** Wallet the row belongs to; null on a redacted cross-scope generic row (A-39). */
  wallet: WalletRefDTO | null;
  /** Counterpart wallet for a visible transfer leg; null otherwise. */
  transferCounterpartWallet?: WalletRefDTO | null;
  deletedAt: string | null;
  createdAt: string;
};

export type TransactionListDTO = {
  rows: TransactionDTO[];
  nextCursor: string | null;
};

export type ActivityWalletSummaryDTO = {
  openingMinor: number;
  moneyInMinor: number;
  moneyOutMinor: number;
  closingMinor: number;
};

/**
 * One calendar day of spending, bucketed in Asia/Jakarta (AC-F2-5). `date` is
 * `YYYY-MM-DD`; days with no spending are present with `amountMinor: 0`.
 */
export type SpendingDayDTO = {
  date: string;
  amountMinor: number;
};

/**
 * Current-month budget (AC-F2-2, AC-F2-2c). When no budget row exists, `isSet`
 * is false and the amount fields are null so the client shows "atur budget"
 * instead of a misleading Rp0. `spentMinor` excludes transfer legs (AC-F2-4).
 * `scope` identifies which independent budget this DTO describes; the two
 * scopes are never summed.
 */
export type BudgetCycleModeDTO = "CALENDAR_MONTH" | "FIXED_DAY" | "END_OF_MONTH";

export type BudgetCycleDTO = {
  mode: BudgetCycleModeDTO;
  /** 1-28 for FIXED_DAY, otherwise null. */
  day: number | null;
};

export type DailyGuidanceStatus =
  | "unset"
  | "safe"
  | "warning"
  | "over_daily"
  | "over_monthly";

export type BudgetDailyGuidanceDTO = {
  scope: "PERSONAL" | "SHARED";
  isSet: boolean;
  status: DailyGuidanceStatus;
  budgetMinor: number | null;
  remainingMinor: number | null;
  spentMinor: number;
  spentTodayMinor: number;
  remainingDays: number;
  startOfDayRemainingMinor: number | null;
  reservedBillsMinor: number;
  reservedBillsCount: number;
  dailyStartLimitMinor: number | null;
  todayRemainingMinor: number | null;
  tomorrowEstimateMinor: number | null;
  spentPercent: number;
  todayPercent: number;
};

export type MonthlyBudgetDTO = {
  periodStart: string;
  periodEnd: string;
  scope: "PERSONAL" | "SHARED";
  isSet: boolean;
  budgetMinor: number | null;
  spentMinor: number;
  remainingMinor: number | null;
  currencyCode: string;
  /** Cycle that owns the period above (AC-F2-2d). */
  cycle: BudgetCycleDTO;
  /** A cycle change that starts at the next period boundary, if any. */
  nextCycle: (BudgetCycleDTO & { effectiveFrom: string }) | null;
  /** Safe-to-spend guidance for today, isolated per scope. */
  dailyGuidance: BudgetDailyGuidanceDTO;
};

/* ── Retention Phase 1: Catat 1-ketuk & Tagihan Rutin ──────────────── */

export type QuickTemplateDTO = {
  id: string;
  label: string;
  type: "MONEY_IN" | "MONEY_OUT";
  amountMinor: number;
  category: string;
  walletId: string;
  wallet: WalletRefDTO | null;
  note: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type QuickTemplateListDTO = {
  templates: QuickTemplateDTO[];
};

export type RecurringBillDTO = {
  id: string;
  scope: WalletScope;
  name: string;
  amountMinor: number;
  dueDay: number;
  category: string;
  walletId: string;
  wallet: WalletRefDTO | null;
  note: string | null;
  isActive: boolean;
  createdByUserId: string;
  dueDate: string | null;
  daysUntilDue: number | null;
  paidThisPeriod: boolean;
  paidAt: string | null;
  paymentTransactionId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type RecurringBillListDTO = {
  bills: RecurringBillDTO[];
};

export type UpcomingBillDTO = {
  id: string;
  scope: WalletScope;
  name: string;
  amountMinor: number;
  dueDay: number;
  category: string;
  walletId: string;
  wallet: WalletRefDTO | null;
  dueDate: string | null;
  daysUntilDue: number | null;
};

/** Lean goal projection for the dashboard card (AC-F2-9). */
export type GoalSummaryDTO = {
  id: string;
  name: string;
  targetAmountMinor: number;
  savedAmountMinor: number;
  currencyCode: string;
  deadline: string | null;
  /** `min(100, saved / target * 100)`, capped at the DTO boundary. */
  progressPercent: number;
};

export type DashboardSpendingDTO = {
  periodStart: string;
  periodEnd: string;
  totalOutMinor: number;
  byDay: SpendingDayDTO[];
};

export type DashboardPeriodKey = "7D" | "30D" | "90D";

export type DashboardDTO = {
  /** Σ over SHARING wallets (active and archived) (A-44). */
  sharedBalanceMinor: number;
  /** Σ over the caller's PERSONAL wallets (A-44); never summed with shared. */
  personalBalanceMinor: number;
  currencyCode: string;
  /** Active wallets only, for the carousel (A-44/C-18). */
  wallets: WalletCardDTO[];
  /** SHARED budget, unchanged meaning. */
  monthlyBudget: MonthlyBudgetDTO;
  /** The caller's PERSONAL budget (T-015); never summed with `monthlyBudget`. */
  personalMonthlyBudget: MonthlyBudgetDTO;
  /** SHARED spending over SHARING wallets, unchanged meaning. */
  spending: DashboardSpendingDTO;
  /** The caller's PERSONAL spending (T-015); never summed with `spending`. */
  personalSpending: DashboardSpendingDTO;
  goals: GoalSummaryDTO[];
  recentActivity: TransactionDTO[];
  /** Jakarta calendar days since the latest active visible row, null when none. */
  daysSinceLastTransaction: number | null;
  /** Unpaid recurring bills due within the next 7 days (incl. overdue this period). */
  upcomingBills: UpcomingBillDTO[];
};

/* ── Monthly report (feat-reporting, AC-F7-1..15) ───────────────────── */

export type ReportScopeDTO = "ALL" | "SHARED" | "PERSONAL";

export type ReportCategoryDTO = {
  /** Stored category label; never invented by the client. */
  name: string;
  amountMinor: number;
};

export type ReportBreakdownDTO = {
  /** Server total; must equal the rendered subtotal. */
  totalMinor: number;
  /** At most four named categories, largest first. */
  categories: ReportCategoryDTO[];
  /** 0 when no uncategorized transaction exists. */
  uncategorizedMinor: number;
  /** Number of named categories outside the top four. */
  otherCategoryCount: number;
  /** Combined amount of those remaining named categories. */
  otherAmountMinor: number;
};

export type MonthlyReportDeltaDTO = {
  /** Null when the previous month had no data for the same scope + wallet. */
  closingMinor: number | null;
  moneyInMinor: number | null;
  moneyOutMinor: number | null;
};

export type DailyBalanceDTO = {
  /** `YYYY-MM-DD` on the Asia/Jakarta calendar. */
  date: string;
  closingMinor: number;
};

/** One complete month of the three-month planning history. */
export type ReportHistoryMonthDTO = {
  /** `YYYY-MM` on the Asia/Jakarta calendar. */
  month: string;
  /** False when the month has no active transaction in scope. */
  hasData: boolean;
  incomeMinor: number;
  expenseMinor: number;
  surplusMinor: number;
};

export type ReportCashflowDTO = {
  incomeMinor: number;
  expenseMinor: number;
  surplusMinor: number;
  previous: {
    available: boolean;
    incomeMinor: number | null;
    expenseMinor: number | null;
    surplusMinor: number | null;
  };
  /** Percent of income kept, or null when income is zero. */
  savingsRatio: number | null;
  /** Average money-out per elapsed day, transfer-free. */
  avgDailyExpenseMinor: number | null;
};

export type ReportEmergencyFundDTO = {
  available: boolean;
  /** 3 for Pribadi, 6 for Bersama/Semua. */
  multiplier: number;
  targetMinor: number | null;
  /** Recorded balance as a percent of target. */
  coveragePercent: number | null;
  gapMinor: number | null;
  surplusMinor: number | null;
};

export type ReportBudgetPaceDTO = {
  /** True only for a current month with a matching, set budget. */
  available: boolean;
  amountMinor: number | null;
  spentMinor: number | null;
  remainingMinor: number | null;
  safeDailyMinor: number | null;
  unavailableReason: "NOT_SET" | "PERIOD_MISMATCH" | "SCOPE_MISMATCH" | "PERIOD_CLOSED" | null;
};

export type ReportBasisSource = "history_3m" | "history_partial" | "current_period" | "none";

export type ReportSafetyDTO = {
  elapsedDays: number;
  totalDays: number;
  remainingDays: number;
  /** Actual average money-out per elapsed day; never the safety limit. */
  avgDailyExpenseMinor: number | null;
  /** Current pace projected to the whole period, null for closed periods. */
  projectedExpenseMinor: number | null;
  runwayMonths: number | null;
  avg3mExpenseMinor: number | null;
  avg3mIncomeMinor: number | null;
  historyComplete: boolean;
  basisSource: ReportBasisSource;
  basisMonths: number;
  baselineExpenseMinor: number | null;
  budget: ReportBudgetPaceDTO;
  emergency: ReportEmergencyFundDTO;
};

export type ReportCategorySignalDTO = {
  /** Stored category key, or empty string for an uncategorized money row. */
  name: string;
  amountMinor: number;
  count: number;
  sharePercent: number;
  previousMinor: number | null;
  changeMinor: number | null;
  changePercent: number | null;
  avg3mMinor: number | null;
  changeVsAvgMinor: number | null;
  changeVsAvgPercent: number | null;
};

export type ReportRecurringDTO = {
  label: string;
  /** Median monthly amount observed in history. */
  amountMinor: number;
  /** Number of distinct months the label appeared in. */
  months: number;
};

export type ReportExpensesDTO = {
  totalMinor: number;
  categories: ReportCategorySignalDTO[];
  recurring: ReportRecurringDTO[];
  recurringTotalMinor: number;
  /** Previous-period category comparison exists for this report. */
  previousAvailable: boolean;
  /** Three complete months exist for category averages. */
  historyComplete: boolean;
  /** The stored `other` category, shown as composition without any cutoff. */
  other: { name: string; amountMinor: number; count: number; sharePercent: number } | null;
};

export type ReportInstallmentDTO = {
  available: boolean;
  avgIncomeMinor: number | null;
  avgExpenseMinor: number | null;
  minSurplusMinor: number | null;
  historyComplete: boolean;
  basisSource: ReportBasisSource;
  basisMonths: number;
  baselineExpenseMinor: number | null;
};

export type ReportIntelligenceDTO = {
  cashflow: ReportCashflowDTO;
  safety: ReportSafetyDTO;
  expenses: ReportExpensesDTO;
  installment: ReportInstallmentDTO;
  history: ReportHistoryMonthDTO[];
};

export type MonthlyReportDTO = {
  month: string;
  periodStart: string;
  periodEnd: string;
  isCurrentMonth: boolean;
  scope: ReportScopeDTO;
  wallet: { id: string; name: string } | null;
  openingMinor: number;
  newWalletOpeningMinor: number;
  moneyInMinor: number;
  moneyOutMinor: number;
  /** Transfer legs entering wallets in this scope. */
  transferInMinor: number;
  /** Transfer legs leaving wallets in this scope. */
  transferOutMinor: number;
  transferNetMinor: number;
  closingMinor: number;
  /** Active rows in the period, including both transfer legs. */
  transactionCount: number;
  /** A new wallet has a transaction dated before the wallet was created. */
  hasBackdatedNewWallet: boolean;
  delta: MonthlyReportDeltaDTO;
  income: ReportBreakdownDTO;
  expense: ReportBreakdownDTO;
  /** One point per calendar day, including days without transactions. */
  dailyBalances: DailyBalanceDTO[];
  /** Five-section financial intelligence, computed from the same scoped data. */
  intelligence: ReportIntelligenceDTO;
};

export type OcrJobStatus = "PROCESSING" | "SUCCEEDED" | "FAILED";

export type OcrErrorCode =
  | "OCR_TIMEOUT"
  | "OCR_RATE_LIMITED"
  | "OCR_INVALID_OUTPUT"
  | "OCR_MODEL_UNAVAILABLE"
  | "OCR_EXCHANGE_RATE_UNAVAILABLE";

/**
 * T-012 retry control errors (envelope `error.code`, HTTP 409). These are not
 * `OcrJob.errorCode` values: a failed scan keeps the model namespace above.
 */
export type OcrRetryControlErrorCode =
  | "OCR_NOT_RETRYABLE"
  | "OCR_RETRY_IN_PROGRESS"
  | "OCR_IMAGE_UNAVAILABLE";

export type OcrMissingField =
  | "merchant"
  | "totalAmountMinor"
  | "occurredAt"
  | "category";

/** Editable draft returned for review; never auto-saved (AC-F3-4). */
export type OcrDraftDTO = {
  merchant: string | null;
  totalAmountMinor: number | null;
  /** Settlement currency after conversion. */
  currencyCode: string | null;
  /** Original currency and amount when the receipt was not denominated in IDR. */
  originalCurrencyCode?: string | null;
  originalAmountMinor?: number | null;
  exchangeRate?: number | null;
  exchangeRateDate?: string | null;
  /** Date-only `YYYY-MM-DD`; converted to 12:00 Asia/Jakarta on save (D-14). */
  occurredAt: string | null;
  category: string | null;
  taxAmountMinor: number | null;
  confidence: number;
  missingFields: OcrMissingField[];
  notes: string | null;
};

export type OcrJobDTO = {
  id: string;
  /** Receipt to reference when the user confirms the draft via POST /api/transactions. */
  receiptId: string;
  status: OcrJobStatus;
  errorCode: OcrErrorCode | null;
  model: string | null;
  confidence: number | null;
  /**
   * Server-computed image-share flag (C-28/A-46). True when any linked
   * transaction (including a soft-deleted link) points to a SHARING wallet.
   * Returned to the uploader only; drives the disclosure variant 2.
   */
  receiptSharedWithHousehold: boolean;
};

export type OcrUploadResultDTO = {
  job: OcrJobDTO;
  draft: OcrDraftDTO | null;
};

/* ── Savings goals (T-007, feat-goals-advisor) ─────────────────────── */

export type GoalDTO = {
  id: string;
  name: string;
  targetAmountMinor: number;
  savedAmountMinor: number;
  currencyCode: string;
  /** Date-only `YYYY-MM-DD`; a past date renders the late badge (AC-F4-1). */
  deadline: string | null;
  /** `min(100, saved / target * 100)`, capped at the DTO boundary (AC-F4-2). */
  progressPercent: number;
  createdByUserId: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type GoalListDTO = {
  rows: GoalDTO[];
  nextCursor: string | null;
};

/* ── Advisor (T-007, feat-goals-advisor, ADR-003) ──────────────────── */

export type AdvisorActionType = "VIEW_GOAL" | "REVIEW_SPENDING" | "NONE";

export type AdvisorActionDTO = {
  label: string;
  type: AdvisorActionType;
};

export type AdvisorInsightDTO = {
  headline: string;
  summary: string;
  actions: AdvisorActionDTO[];
  limitations: string | null;
  sourcePeriod: { start: string; end: string };
  /** Stored for traceability; the UI never renders the model name (A-30). */
  model: string;
  /** ISO 8601 UTC instant. */
  generatedAt: string;
  expiresAt: string;
};

export type AdvisorDelivery = "FRESH" | "CACHE";

export type AdvisorInsightResponseDTO = {
  insight: AdvisorInsightDTO;
  delivery: AdvisorDelivery;
};

/* ── Statement imports (Kejar Catatan) ─────────────────────────────────── */

export type ImportBatchStatus =
  | "PARSING"
  | "REVIEW"
  | "CONFIRMED"
  | "PARTIAL"
  | "FAILED"
  | "EXPIRED";

export type ImportDraftRowStatus =
  | "READY"
  | "NEEDS_REVIEW"
  | "DUPLICATE_CANDIDATE"
  | "INVALID"
  | "SKIPPED"
  | "SAVED"
  | "SAVE_FAILED";

export type ImportDraftRowType = "MONEY_IN" | "MONEY_OUT" | "TRANSFER";

export const IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE =
  "Keterangan menunjukkan kemungkinan transfer masuk. Jika dana berasal dari dompet sendiri, lewati baris ini agar tidak dihitung sebagai pemasukan. Jika dari pihak lain, konfirmasikan sebagai uang masuk.";
export const IMPORT_UNKNOWN_TRANSFER_DIRECTION_REVIEW_ISSUE =
  "Arah transfer belum jelas dari file. Pilih jenis transaksi yang sesuai sebelum mengikutkan baris ini.";

export type ImportBatchFormat = "CSV" | "XLSX" | "PDF_TEXT";

export type ImportBatchCountsDTO = {
  total: number;
  ready: number;
  needsReview: number;
  duplicates: number;
  invalid: number;
  skipped: number;
  saved: number;
};

export type ImportBatchChecksumDTO = {
  available: boolean;
  matched: boolean | null;
  debitCount: number | null;
  debitTotal: number | null;
  creditCount: number | null;
  creditTotal: number | null;
  openingBalance: number | null;
  closingBalance: number | null;
  skippedOpeningBalanceRows: number;
};

export type ImportBatchDTO = {
  id: string;
  status: ImportBatchStatus;
  wallet: WalletRefDTO;
  sourceFormat: ImportBatchFormat;
  fileSizeBytes: number;
  counts: ImportBatchCountsDTO;
  checksumSummary: ImportBatchChecksumDTO;
  createdAt: string;
  expiresAt: string;
  confirmedAt: string | null;
  undoneAt: string | null;
};

export type ImportDraftRowDTO = {
  id: string;
  sourceOrdinal: number;
  sourceLocation: string | null;
  occurredAt: string | null;
  amountMinor: number | null;
  currencyCode: string;
  type: ImportDraftRowType | null;
  category: string | null;
  merchant: string | null;
  sourceStatus: string | null;
  confidence: number | null;
  included: boolean;
  reviewStatus: ImportDraftRowStatus;
  targetWalletId: string | null;
  duplicateOfTransactionId: string | null;
  transactionId: string | null;
  rawSnippet: string | null;
  issues: string[];
  duplicateHint: string | null;
};

export type ImportBatchPageDTO = {
  batch: ImportBatchDTO;
  rows: ImportDraftRowDTO[];
  nextCursor: string | null;
};

export type ImportConfirmTransactionDTO = {
  rowId: string;
  transactionId: string;
  type: "MONEY_IN" | "MONEY_OUT";
  walletId: string;
  transferGroupId: string | null;
};

export type ImportConfirmResultDTO = {
  batch: ImportBatchDTO;
  savedRowIds: string[];
  skippedRowIds: string[];
  transactions: ImportConfirmTransactionDTO[];
  counts: ImportBatchCountsDTO;
};

export type ImportUndoResultDTO = {
  batch: ImportBatchDTO;
  restoredRows: number;
  softDeletedTransactions: number;
};

/* Gmail Auto-Sync & PWA Web Push (Fitur 9) */

export type GmailConnectionStatusDTO =
  | "ACTIVE"
  | "PAUSED"
  | "REAUTH_REQUIRED"
  | "DISCONNECTED";

export type GmailSyncItemStatusDTO =
  | "AUTO_SAVED"
  | "NEEDS_REVIEW"
  | "CONFIRMED"
  | "SKIPPED"
  | "DUPLICATE"
  | "FAILED";

export type NotificationPreferencesDTO = {
  notifyGmailAutoSaved: boolean;
  notifyGmailNeedsReview: boolean;
};

export type PushSubscriptionDTO = {
  id: string;
  /** Browser push endpoint, used by the settings sheet to match this device. */
  endpoint: string;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};

export type NotificationStatusDTO = {
  publicKey: string | null;
  enabled: boolean;
  subscriptions: PushSubscriptionDTO[];
  preferences: NotificationPreferencesDTO;
};

export type GmailConnectionDTO = {
  id: string;
  gmailEmail: string;
  status: GmailConnectionStatusDTO;
  fallbackWalletId: string | null;
  useFallbackWallet: boolean;
  autoSaveEnabled: boolean;
  autoSaveMinConfidence: number;
  lastSyncedAt: string | null;
  lastErrorCode: string | null;
  watchExpiration: string | null;
  createdAt: string;
};

export type GmailWalletRuleDTO = {
  id: string;
  institutionKey: string;
  senderDomain: string | null;
  accountLast4: string | null;
  targetWalletId: string;
  targetWallet: WalletRefDTO | null;
  createdAt: string;
};

export type GmailExtractedDTO = {
  isFinancialSlip: boolean;
  type: "MONEY_IN" | "MONEY_OUT" | null;
  amountMinor: number | null;
  currencyCode: string | null;
  occurredAt: string | null;
  category: string | null;
  sourceInstitution: string | null;
  accountLast4: string | null;
  merchant: string | null;
  isCashWithdrawal?: boolean;
  confidence: number;
  notes: string | null;
};

export type GmailSyncItemDTO = {
  id: string;
  connectionId: string;
  gmailMessageId: string;
  gmailThreadId: string | null;
  receivedAt: string;
  sender: string;
  subject: string;
  status: GmailSyncItemStatusDTO;
  extracted: GmailExtractedDTO | null;
  detectedInstitutionKey: string | null;
  detectedAccountLast4: string | null;
  resolvedWalletId: string | null;
  routingReason: string | null;
  confidence: number | null;
  transactionId: string | null;
  duplicateOfTransactionId: string | null;
  errorCode: string | null;
  candidateWalletIds: string[];
  createdAt: string;
};

export type GmailIntegrationDTO = {
  connections: GmailConnectionDTO[];
  walletRules: GmailWalletRuleDTO[];
  pendingReviewCount: number;
};

export type GmailSyncResultDTO = {
  processed: number;
  autoSaved: number;
  needsReview: number;
  skipped: number;
  failed: number;
};
