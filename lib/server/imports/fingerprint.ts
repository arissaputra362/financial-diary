import { formatDateLabel, toJakartaDateOnly } from "@/lib/dates";
import { formatIDR } from "@/lib/format";
import {
  CATEGORIES,
  MONEY_IN_CATEGORIES,
  MONEY_OUT_CATEGORIES,
} from "@/lib/server/contracts/transactions";
import type { TransactionType } from "@/types/api";
import type { ParsedDraftRow } from "./types";
import { sha256Hex } from "./validation";

export interface RowFingerprintInput {
  walletId: string;
  date: string | null;
  amountMinor: number | null;
  type: TransactionType | null;
  description: string;
  sourceOrdinal: number;
}

export interface ExistingWalletTransaction {
  id: string;
  occurredAt: string | Date;
  amountMinor: number;
  type: TransactionType;
  merchant?: string | null;
  note?: string | null;
  category?: string | null;
  walletName?: string | null;
}

export interface CategorySuggestion {
  category: (typeof CATEGORIES)[number] | null;
  confidence: number;
}

const VALID_CATEGORY_SET = new Set<string>(CATEGORIES);
const MONEY_IN_SET = new Set<string>(MONEY_IN_CATEGORIES);
const MONEY_OUT_SET = new Set<string>(MONEY_OUT_CATEGORIES);

const MONEY_IN_RULES: Array<{ category: (typeof MONEY_IN_CATEGORIES)[number]; keywords: string[]; confidence: number }> = [
  {
    category: "income",
    keywords: [
      "gaji",
      "payroll",
      "salary",
      "honor",
      "komisi",
      "dividen",
      "bunga",
      "proyek",
      "klien",
      "invoice",
      "pendapatan",
      "upah",
      "bonus",
      "thr",
      "penjualan",
    ],
    confidence: 0.88,
  },
  {
    category: "gift_donation",
    keywords: ["hadiah", "kado", "angpao", "donasi", "hibah", "sedekah", "zakat", "infaq"],
    confidence: 0.84,
  },
  {
    category: "other",
    keywords: ["refund", "pengembalian", "cashback", "reversal", "koreksi", "top-up", "topup"],
    confidence: 0.72,
  },
];

const MONEY_OUT_RULES: Array<{ category: (typeof MONEY_OUT_CATEGORIES)[number]; keywords: string[]; confidence: number }> = [
  {
    category: "food",
    keywords: [
      "kopi",
      "coffee",
      "starbucks",
      "kenangan",
      "janji jiwa",
      "fore",
      "warung",
      "resto",
      "restoran",
      "cafe",
      "kafe",
      "makan",
      "bakso",
      "mie",
      "soto",
      "nasi",
      "gofood",
      "grabfood",
      "shopeefood",
      "hokben",
      "solaria",
      "bakery",
      "roti",
      "kuliner",
      "kantin",
    ],
    confidence: 0.86,
  },
  {
    category: "transport",
    keywords: [
      "gojek",
      "goride",
      "gocar",
      "grab",
      "grabbike",
      "grabcar",
      "bluebird",
      "taksi",
      "taxi",
      "kereta",
      "kai",
      "mrt",
      "lrt",
      "transjakarta",
      "commuter",
      "e-toll",
      "tol",
      "parkir",
      "spbu",
      "pertamina",
      "shell",
      "bbm",
      "bensin",
      "garuda",
      "citilink",
      "traveloka",
    ],
    confidence: 0.86,
  },
  {
    category: "bills",
    keywords: [
      "pln",
      "listrik",
      "pdam",
      "internet",
      "indihome",
      "biznet",
      "myrepublic",
      "firstmedia",
      "telkom",
      "telkomsel",
      "indosat",
      "smartfren",
      "pulsa",
      "paket data",
      "bpjs",
      "pajak",
      "pbb",
      "tagihan",
      "cicilan",
      "angsuran",
      "asuransi",
      "iuran",
      "biaya adm",
      "biaya admin",
      "admin bulanan",
    ],
    confidence: 0.88,
  },
  {
    category: "shopping",
    keywords: [
      "indomaret",
      "alfamart",
      "alfamidi",
      "supermarket",
      "superindo",
      "hypermart",
      "tokopedia",
      "shopee",
      "lazada",
      "blibli",
      "marketplace",
      "belanja",
      "uniqlo",
      "ikea",
      "gramedia",
      "toko",
    ],
    confidence: 0.82,
  },
  {
    category: "health",
    keywords: [
      "apotek",
      "apotik",
      "kimia farma",
      "k24",
      "guardian",
      "watsons",
      "klinik",
      "rumah sakit",
      "rsud",
      "dokter",
      "halodoc",
      "alodokter",
      "prodia",
      "obat",
      "kesehatan",
      "gigi",
    ],
    confidence: 0.87,
  },
  {
    category: "education",
    keywords: [
      "sekolah",
      "kuliah",
      "universitas",
      "kampus",
      "spp",
      "ukt",
      "kursus",
      "bimbel",
      "ruangguru",
      "udemy",
      "coursera",
      "buku",
      "pendidikan",
      "seminar",
      "pelatihan",
    ],
    confidence: 0.85,
  },
  {
    category: "entertainment",
    keywords: [
      "bioskop",
      "cinema",
      "xxi",
      "cgv",
      "netflix",
      "spotify",
      "youtube",
      "disney",
      "vidio",
      "steam",
      "playstation",
      "hiburan",
      "konser",
      "rekreasi",
      "wisata",
      "hotel",
    ],
    confidence: 0.84,
  },
  {
    category: "gift_donation",
    keywords: ["donasi", "sedekah", "zakat", "infaq", "wakaf", "kitabisa", "baznas", "kado", "hadiah", "sumbangan"],
    confidence: 0.84,
  },
  {
    category: "other",
    keywords: ["biaya txn", "biaya transaksi", "biaya transfer"],
    confidence: 0.78,
  },
];

function containsKeyword(normalizedText: string, keyword: string): boolean {
  if (keyword.includes(" ")) return normalizedText.includes(keyword);
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(normalizedText);
}

/** Deterministic Indonesian merchant-to-category suggestion using canonical categories. */
export function suggestCategory(
  merchantOrDesc: string,
  type: TransactionType | null,
): CategorySuggestion {
  if (!type || type === "TRANSFER") {
    return { category: null, confidence: 0 };
  }

  const normalized = merchantOrDesc.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized) {
    return { category: "other", confidence: 0.3 };
  }

  const rules = type === "MONEY_IN" ? MONEY_IN_RULES : MONEY_OUT_RULES;
  const allowedSet = type === "MONEY_IN" ? MONEY_IN_SET : MONEY_OUT_SET;

  for (const rule of rules) {
    if (!allowedSet.has(rule.category) || !VALID_CATEGORY_SET.has(rule.category)) continue;
    if (rule.keywords.some((keyword) => containsKeyword(normalized, keyword))) {
      return { category: rule.category, confidence: rule.confidence };
    }
  }

  return { category: "other", confidence: 0.35 };
}

export function computeRowFingerprint(input: RowFingerprintInput): string {
  const normalizedDesc = input.description.trim().toLowerCase().replace(/\s+/g, " ");
  const normalizedAmount =
    input.amountMinor !== null ? String(Math.round(input.amountMinor * 100)) : "null";

  const canonical = JSON.stringify([
    input.walletId,
    input.date ?? "",
    normalizedAmount,
    input.type ?? "",
    normalizedDesc,
    input.sourceOrdinal,
  ]);

  return sha256Hex(Buffer.from(canonical, "utf8"));
}

function toJakartaDateString(value: string | Date): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : toJakartaDateOnly(value);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : toJakartaDateOnly(parsed);
}

function toDaySerial(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Math.floor(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) / 86_400_000);
}

function normalizeTextTokens(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((token) => token.length >= 2),
  );
}

function tokenOverlapScore(a: string, b: string): number {
  const tokensA = normalizeTextTokens(a);
  const tokensB = normalizeTextTokens(b);
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let shared = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) shared += 1;
  }
  return shared;
}

/**
 * Flags potential duplicate drafts by matching date (+/-1 day), exact IDR amount,
 * and transaction direction against existing wallet transactions.
 */
export function matchDuplicateCandidates(
  draftRows: readonly ParsedDraftRow[],
  existingTransactions: readonly ExistingWalletTransaction[],
): ParsedDraftRow[] {
  const indexed = existingTransactions
    .map((tx) => {
      const dateStr = toJakartaDateString(tx.occurredAt);
      if (!dateStr) return null;
      return {
        tx,
        dateStr,
        daySerial: toDaySerial(dateStr),
        cents: Math.round(tx.amountMinor * 100),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return draftRows.map((row) => {
    if (!row.occurredAt || row.amountMinor === null || row.type === null) {
      return { ...row };
    }

    const rowDay = toDaySerial(row.occurredAt);
    const rowCents = Math.round(row.amountMinor * 100);

    let bestMatch: (typeof indexed)[number] | null = null;
    let bestScore = -1;

    for (const candidate of indexed) {
      if (candidate.cents !== rowCents) continue;
      if (candidate.tx.type !== row.type) continue;
      const dayDiff = Math.abs(candidate.daySerial - rowDay);
      if (dayDiff > 1) continue;

      const candidateText = [candidate.tx.merchant, candidate.tx.note]
        .filter(Boolean)
        .join(" ");
      const score = (dayDiff === 0 ? 10 : 0) + tokenOverlapScore(row.description, candidateText);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = candidate;
      }
    }

    if (!bestMatch) {
      return { ...row };
    }

    const txLabel = bestMatch.tx.merchant?.trim() || bestMatch.tx.category?.trim() || "";
    const hintParts = [formatIDR(bestMatch.tx.amountMinor), txLabel].filter(Boolean).join(" · ");
    const walletSuffix = bestMatch.tx.walletName ? ` di ${bestMatch.tx.walletName}` : "";

    return {
      ...row,
      reviewStatus: "DUPLICATE_CANDIDATE",
      included: false,
      duplicateOfTransactionId: bestMatch.tx.id,
      duplicateHint: `Mirip transaksi pada ${formatDateLabel(bestMatch.dateStr)} (${hintParts})${walletSuffix}.`,
    };
  });
}
