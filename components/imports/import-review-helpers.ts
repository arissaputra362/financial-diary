import {
  CATEGORY_LABELS,
  MONEY_IN_CATEGORIES,
  MONEY_OUT_CATEGORIES,
} from "@/components/transactions/categories";
import { formatDateLabel, jakartaDateKey } from "@/lib/dates";
import type {
  ImportBatchCountsDTO,
  ImportDraftRowDTO,
  ImportDraftRowType,
  WalletDTO,
} from "@/types/api";

export type ImportReviewFilter =
  | "ALL"
  | "NEEDS_REVIEW"
  | "DUPLICATE_CANDIDATE"
  | "READY"
  | "SKIPPED";

export interface ImportDateGroup {
  date: string;
  label: string;
  rows: ImportDraftRowDTO[];
}

export interface ImportReviewFilterCounts {
  ALL: number;
  NEEDS_REVIEW: number;
  DUPLICATE_CANDIDATE: number;
  READY: number;
  SKIPPED: number;
}

export type ImportRowTypeChangePayload =
  | { type: "TRANSFER"; category: null }
  | { type: "MONEY_IN" | "MONEY_OUT"; targetWalletId: null; category: string };

export interface ImportErrorCopy {
  kind: "password" | "duplicate" | "needs_ocr" | "expired" | "error";
  title: string;
  message: string;
}

export function groupImportRowsByDate(rows: readonly ImportDraftRowDTO[]): ImportDateGroup[] {
  const groups: ImportDateGroup[] = [];
  const byDate = new Map<string, ImportDateGroup>();

  for (const row of rows) {
    const dateKey = row.occurredAt ? jakartaDateKey(row.occurredAt) : "NO_DATE";
    let group = byDate.get(dateKey);
    if (!group) {
      group = {
        date: dateKey,
        label: dateKey === "NO_DATE" ? "Tanpa tanggal" : formatDateLabel(dateKey),
        rows: [],
      };
      byDate.set(dateKey, group);
      groups.push(group);
    }
    group.rows.push(row);
  }

  return groups;
}

export function matchesImportRowFilter(
  row: ImportDraftRowDTO,
  filter: ImportReviewFilter,
): boolean {
  if (filter === "ALL") return true;
  if (filter === "NEEDS_REVIEW") {
    return (
      row.reviewStatus === "NEEDS_REVIEW" ||
      row.reviewStatus === "INVALID" ||
      row.reviewStatus === "SAVE_FAILED"
    );
  }
  return row.reviewStatus === filter;
}

export function filterImportRows(
  rows: readonly ImportDraftRowDTO[],
  filter: ImportReviewFilter,
  query: string,
  walletsById?: ReadonlyMap<string, WalletDTO>,
): ImportDraftRowDTO[] {
  const normalizedQuery = query.trim().toLowerCase();

  return rows.filter((row) => {
    if (!matchesImportRowFilter(row, filter)) return false;
    if (!normalizedQuery) return true;

    const categoryName = row.category ? (CATEGORY_LABELS[row.category] ?? row.category) : "";
    const targetWalletName = row.targetWalletId
      ? (walletsById?.get(row.targetWalletId)?.name ?? "")
      : "";

    return (
      (row.merchant ?? "").toLowerCase().includes(normalizedQuery) ||
      (row.rawSnippet ?? "").toLowerCase().includes(normalizedQuery) ||
      (row.sourceLocation ?? "").toLowerCase().includes(normalizedQuery) ||
      categoryName.toLowerCase().includes(normalizedQuery) ||
      targetWalletName.toLowerCase().includes(normalizedQuery)
    );
  });
}

export function computeImportFilterCounts(
  rows: readonly ImportDraftRowDTO[],
  batchCounts?: ImportBatchCountsDTO,
  hasMorePages = false,
): ImportReviewFilterCounts {
  if (batchCounts && hasMorePages) {
    return {
      ALL: batchCounts.total,
      NEEDS_REVIEW: batchCounts.needsReview + batchCounts.invalid,
      DUPLICATE_CANDIDATE: batchCounts.duplicates,
      READY: batchCounts.ready,
      SKIPPED: batchCounts.skipped,
    };
  }

  let needsReview = 0;
  let duplicates = 0;
  let ready = 0;
  let skipped = 0;

  for (const row of rows) {
    if (
      row.reviewStatus === "NEEDS_REVIEW" ||
      row.reviewStatus === "INVALID" ||
      row.reviewStatus === "SAVE_FAILED"
    ) {
      needsReview += 1;
    } else if (row.reviewStatus === "DUPLICATE_CANDIDATE") {
      duplicates += 1;
    } else if (row.reviewStatus === "READY") {
      ready += 1;
    } else if (row.reviewStatus === "SKIPPED") {
      skipped += 1;
    }
  }

  return {
    ALL: rows.length,
    NEEDS_REVIEW: needsReview,
    DUPLICATE_CANDIDATE: duplicates,
    READY: ready,
    SKIPPED: skipped,
  };
}

export function adjustImportBatchCountsForRow(
  counts: ImportBatchCountsDTO,
  previousStatus: ImportDraftRowDTO["reviewStatus"],
  nextStatus: ImportDraftRowDTO["reviewStatus"],
): ImportBatchCountsDTO {
  if (previousStatus === nextStatus) return counts;

  const countKey = (status: ImportDraftRowDTO["reviewStatus"]): keyof ImportBatchCountsDTO | null => {
    if (status === "READY") return "ready";
    if (status === "NEEDS_REVIEW") return "needsReview";
    if (status === "DUPLICATE_CANDIDATE") return "duplicates";
    if (status === "INVALID") return "invalid";
    if (status === "SKIPPED") return "skipped";
    if (status === "SAVED") return "saved";
    return null;
  };

  const next = { ...counts };
  const previousKey = countKey(previousStatus);
  const nextKey = countKey(nextStatus);
  if (previousKey) next[previousKey] = Math.max(0, next[previousKey] - 1);
  if (nextKey) next[nextKey] += 1;
  return next;
}

export function buildTypeChangePatch(
  nextType: ImportDraftRowType,
  currentCategory: string | null,
): ImportRowTypeChangePayload {
  if (nextType === "TRANSFER") {
    return { type: "TRANSFER", category: null };
  }

  const allowed: readonly string[] =
    nextType === "MONEY_IN" ? MONEY_IN_CATEGORIES : MONEY_OUT_CATEGORIES;
  const fallbackCategory = nextType === "MONEY_IN" ? MONEY_IN_CATEGORIES[0] : "other";
  const category =
    currentCategory && allowed.includes(currentCategory) ? currentCategory : fallbackCategory;

  return {
    type: nextType,
    targetWalletId: null,
    category,
  };
}

export function collectConfirmableRowIds(rows: readonly ImportDraftRowDTO[]): string[] {
  return rows
    .filter((row) => row.included && row.reviewStatus !== "SAVED")
    .map((row) => row.id);
}

export function summarizeSelectedImportRows(
  rows: readonly ImportDraftRowDTO[],
  totalRowsCount?: number,
) {
  let out = 0;
  let inflow = 0;
  let transfer = 0;

  for (const row of rows) {
    if (!row.included || row.reviewStatus === "SAVED") continue;
    if (row.type === "MONEY_OUT") out += 1;
    else if (row.type === "MONEY_IN") inflow += 1;
    else if (row.type === "TRANSFER") transfer += 1;
  }

  const selected = out + inflow + transfer;
  const total = totalRowsCount ?? rows.length;
  return {
    total: selected,
    out,
    in: inflow,
    transfer,
    skipped: Math.max(0, total - selected),
  };
}

export function mergeImportRows(
  current: readonly ImportDraftRowDTO[],
  incoming: readonly ImportDraftRowDTO[],
): ImportDraftRowDTO[] {
  const seen = new Set(current.map((row) => row.id));
  const merged = [...current];
  for (const row of incoming) {
    if (!seen.has(row.id)) {
      seen.add(row.id);
      merged.push(row);
    }
  }
  return merged;
}

const IMPORT_ERROR_MAP: Record<string, ImportErrorCopy> = {
  PASSWORD_REQUIRED: {
    kind: "password",
    title: "PDF dilindungi kata sandi buka",
    message:
      "Masukkan kata sandi sekali untuk membaca isi berkas. Kata sandi tidak pernah disimpan.",
  },
  INVALID_PASSWORD: {
    kind: "password",
    title: "Kata sandi PDF tidak cocok",
    message: "Kata sandi buka PDF salah. Periksa kembali lalu coba lagi.",
  },
  DUPLICATE_IMPORT: {
    kind: "duplicate",
    title: "Berkas ini sudah pernah diimpor",
    message: "Berkas mutasi yang sama sudah pernah diproses di daftar impor keluargamu.",
  },
  NEEDS_OCR: {
    kind: "needs_ocr",
    title: "PDF hasil pindai (scan) belum dapat diproses otomatis",
    message:
      "PDF ini berbentuk hasil pindai (scan) tanpa lapisan teks yang bisa dibaca, dan jalur OCR mutasi disiapkan terpisah. Pilih berkas CSV, XLSX tanpa makro, atau PDF teks.",
  },
  MACRO_REJECTED: {
    kind: "error",
    title: "Berkas ditolak: mengandung makro aktif (.xlsm)",
    message:
      "Demi keamanan, ekspor spreadsheet dengan makro tidak dapat diimpor. Simpan ulang sebagai .xlsx standar atau .csv lalu unggah lagi.",
  },
  FILE_TOO_LARGE: {
    kind: "error",
    title: "Ukuran berkas melebihi batas",
    message:
      "Ukuran berkas maksimal adalah 10 MB. Pecah periode mutasi menjadi berkas yang lebih kecil.",
  },
  UNSUPPORTED_FORMAT: {
    kind: "error",
    title: "Format berkas tidak didukung",
    message: "Unggah berkas mutasi berformat CSV, XLSX tanpa makro, atau PDF teks.",
  },
  ROW_LIMIT_EXCEEDED: {
    kind: "error",
    title: "Jumlah baris melebihi batas",
    message:
      "Maksimal 5.000 baris transaksi per berkas impor. Pecah periode mutasi menjadi beberapa berkas.",
  },
  PAGE_LIMIT_EXCEEDED: {
    kind: "error",
    title: "Jumlah halaman PDF melebihi batas",
    message: "Maksimal 25 halaman per berkas PDF. Pecah berkas menjadi periode yang lebih singkat.",
  },
  CORRUPT_FILE: {
    kind: "error",
    title: "Berkas rusak atau tidak terbaca",
    message: "Isi berkas tidak dapat diproses. Unduh ulang mutasi dari bank lalu coba lagi.",
  },
  EMPTY_FILE: {
    kind: "error",
    title: "Berkas kosong",
    message: "Berkas tidak berisi baris transaksi yang dapat diimpor.",
  },
  EMPTY_OR_INVALID_FILE: {
    kind: "error",
    title: "Berkas tidak valid atau kosong",
    message:
      "Pastikan berkas adalah mutasi CSV, XLSX tanpa makro, atau PDF teks yang berisi baris transaksi.",
  },
  UNSUPPORTED_CURRENCY: {
    kind: "error",
    title: "Mata uang belum didukung",
    message: "Saat ini impor mutasi hanya mendukung transaksi dalam mata uang IDR.",
  },
  IMPORT_EXPIRED: {
    kind: "expired",
    title: "Draft impor sudah kedaluwarsa",
    message:
      "Masa tinjau draft impor ini telah berakhir. Unggah ulang berkas mutasi jika masih diperlukan.",
  },
  IMPORT_NOT_REVIEWABLE: {
    kind: "error",
    title: "Draft impor tidak dapat diubah",
    message: "Status batch impor ini sudah berubah dan tidak lagi dalam mode tinjau.",
  },
  IMPORT_NOT_UNDOABLE: {
    kind: "error",
    title: "Impor belum dapat dibatalkan",
    message: "Batch impor ini belum dikonfirmasi atau sudah pernah dibatalkan.",
  },
  DUPLICATE_REQUIRES_DECISION: {
    kind: "error",
    title: "Kandidat duplikat perlu keputusan",
    message:
      "Kandidat duplikat memerlukan keputusan eksplisit (ikutkan atau lewati) sebelum disimpan.",
  },
  TRANSFER_WALLET_INVALID: {
    kind: "error",
    title: "Dompet tujuan transfer tidak valid",
    message: "Pilih dompet tujuan yang aktif dan berbeda dari dompet sumber batch.",
  },
  WALLET_UNAVAILABLE: {
    kind: "error",
    title: "Dompet tidak tersedia",
    message: "Dompet yang dipilih sudah diarsipkan. Pilih dompet aktif lain.",
  },
  EMPTY_SELECTION: {
    kind: "error",
    title: "Belum ada transaksi dipilih",
    message: "Pilih minimal satu transaksi untuk disimpan ke buku kas.",
  },
  VALIDATION_ERROR: {
    kind: "error",
    title: "Periksa data yang diisi",
    message: "Sebagian data belum memenuhi aturan impor.",
  },
  IDEMPOTENCY_CONFLICT: {
    kind: "error",
    title: "Permintaan sebelumnya masih diproses",
    message: "Tunggu sebentar lalu muat ulang status batch sebelum mencoba lagi.",
  },
  NOT_FOUND: {
    kind: "error",
    title: "Data tidak ditemukan",
    message: "Batch impor, baris, atau dompet yang diminta tidak tersedia.",
  },
};

export function mapImportErrorCopy(
  code?: string | null,
  fallbackMessage?: string | null,
  fieldErrors?: Record<string, string[]> | null,
): ImportErrorCopy {
  const mapped = code ? IMPORT_ERROR_MAP[code] : undefined;
  const firstFieldMessage = fieldErrors
    ? Object.values(fieldErrors).flat().find((msg) => typeof msg === "string" && msg.trim().length > 0)
    : undefined;

  if (mapped) {
    return {
      ...mapped,
      message:
        code === "VALIDATION_ERROR" ||
        code === "TRANSFER_WALLET_INVALID" ||
        code === "DUPLICATE_REQUIRES_DECISION" ||
        code === "WALLET_UNAVAILABLE"
          ? (firstFieldMessage ?? fallbackMessage ?? mapped.message)
          : mapped.message,
    };
  }

  return {
    kind: "error",
    title: "Impor mutasi gagal",
    message:
      firstFieldMessage ||
      fallbackMessage ||
      "Terjadi kesalahan saat memproses impor. Coba lagi.",
  };
}

const IMPORT_BATCH_STATUS_LABELS: Record<string, string> = {
  REVIEW: "Draft tinjau",
  CONFIRMED: "Tersimpan",
  PARTIAL: "Tersimpan sebagian",
  EXPIRED: "Kedaluwarsa",
  PARSING: "Diproses",
  FAILED: "Gagal",
};

export function formatImportBatchStatus(status: string): string {
  return IMPORT_BATCH_STATUS_LABELS[status] ?? status;
}
