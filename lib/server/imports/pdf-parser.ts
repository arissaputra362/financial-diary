import { extractTextItems, getDocumentProxy, inspectPages, type StructuredTextItem } from "unpdf";
import { PasswordResponses } from "unpdf/pdfjs";
import type { TransactionType } from "@/types/api";
import { IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE } from "@/types/api";
import { suggestCategory } from "./fingerprint";
import {
  normalizeJakartaDate,
  parseExactIdrMoney,
  resolveMonthNumber,
} from "./normalize";
import {
  ImportParseError,
  type ChecksumSummary,
  type ParsedDraftRow,
} from "./types";
import { MAX_PDF_PAGES } from "./validation";

const ROW_START_DATE_REGEX = /^(\d{2}\/\d{2}(?:\/\d{2,4})?)\s+(.*)$/;
const MONEY_TOKEN_REGEX = /\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?|\d+[.,]\d{2}/g;

interface PdfLine {
  pageNumber: number;
  text: string;
}

interface ParsedFooterSummary {
  openingBalanceMinor: number | null;
  closingBalanceMinor: number | null;
  expectedCreditTotal: number | null;
  expectedCreditCents: number | null;
  expectedCreditCount: number | null;
  expectedDebitTotal: number | null;
  expectedDebitCents: number | null;
  expectedDebitCount: number | null;
}

function reconstructPageLines(
  items: readonly StructuredTextItem[],
  pageNumber: number,
): PdfLine[] {
  const nonEmpty = items.filter((item) => item.str.trim() !== "");
  if (nonEmpty.length === 0) return [];

  const sorted = [...nonEmpty].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Array<{ y: number; items: StructuredTextItem[] }> = [];

  for (const item of sorted) {
    const existing = rows.find((row) => Math.abs(row.y - item.y) <= 2.5);
    if (existing) {
      existing.items.push(item);
    } else {
      rows.push({ y: item.y, items: [item] });
    }
  }

  const lines: PdfLine[] = [];
  for (const row of rows) {
    const lineItems = [...row.items].sort((a, b) => a.x - b.x);
    let text = "";
    let prevEndX: number | null = null;
    for (const item of lineItems) {
      const part = item.str.trim();
      if (!part) continue;
      if (prevEndX !== null) {
        const gap = item.x - prevEndX;
        text += gap > 2 ? " " : text.endsWith(" ") ? "" : " ";
      }
      text += part;
      prevEndX = item.x + Math.max(0, item.width);
    }
    const cleaned = text.replace(/\s+/g, " ").trim();
    if (cleaned) {
      lines.push({ pageNumber, text: cleaned });
    }
  }

  return lines;
}

function extractPeriodInfo(lines: readonly PdfLine[]): {
  periodLabel: string | null;
  year: number | undefined;
} {
  for (const line of lines.slice(0, 40)) {
    const match = /\bPERIODE\s*:?\s*([A-Z]+)\s+(\d{4})/i.exec(line.text);
    if (match && resolveMonthNumber(match[1]!)) {
      return {
        periodLabel: `${match[1]!.toUpperCase()} ${match[2]}`,
        year: Number(match[2]),
      };
    }
    const numericPeriod = /\bPERIODE\s*:?\s*\d{2}\/\d{2}\/(\d{4})/i.exec(line.text);
    if (numericPeriod) {
      return {
        periodLabel: line.text.replace(/^PERIODE\s*:?\s*/i, "").trim(),
        year: Number(numericPeriod[1]),
      };
    }
  }
  return { periodLabel: null, year: undefined };
}

function isSkippableLine(text: string): boolean {
  const upper = text.toUpperCase();
  if (/^TANGGAL\s+KETERANGAN\b/.test(upper)) return true;
  if (/^HALAMAN\s+\d+/.test(upper)) return true;
  if (/^PAGE\s+\d+/.test(upper)) return true;
  if (/^BERSAMBUNG KE HALAMAN/.test(upper)) return true;
  if (/^CATATAN\s*:/.test(upper)) return true;
  return false;
}

function parseSummaryLineCountAndAmount(
  text: string,
): { count: number | null; amountMinor: number | null; cents: number | null } {
  const afterLabel = text.replace(/^.*?\b(?:MUTASI\s+(?:CR|DB))\b\s*:?\s*/i, "").trim();
  const tokens = afterLabel.split(/\s+/).filter(Boolean);

  let count: number | null = null;
  let amountMinor: number | null = null;
  let cents: number | null = null;

  for (const rawToken of tokens) {
    const clean = rawToken.replace(/[()]/g, "");
    if (/^\d{1,5}$/.test(clean) && count === null) {
      count = Number(clean);
      continue;
    }
    if (/[.,]/.test(clean) && amountMinor === null) {
      const parsed = parseExactIdrMoney(clean);
      if (parsed) {
        amountMinor = parsed.amountMinor;
        cents = parsed.cents;
      }
    }
  }

  return { count, amountMinor, cents };
}

function parseFooterSummary(lines: readonly PdfLine[]): ParsedFooterSummary {
  const summary: ParsedFooterSummary = {
    openingBalanceMinor: null,
    closingBalanceMinor: null,
    expectedCreditTotal: null,
    expectedCreditCents: null,
    expectedCreditCount: null,
    expectedDebitTotal: null,
    expectedDebitCents: null,
    expectedDebitCount: null,
  };

  for (const line of lines) {
    const upper = line.text.toUpperCase();
    if (/^(?:\d{2}\/\d{2}\s+)?SALDO AWAL\b/.test(upper)) {
      const moneyMatches = [...line.text.matchAll(MONEY_TOKEN_REGEX)];
      const last = moneyMatches[moneyMatches.length - 1]?.[0];
      if (last) {
        const parsed = parseExactIdrMoney(last);
        if (parsed && summary.openingBalanceMinor === null) {
          summary.openingBalanceMinor = parsed.amountMinor;
        }
      }
    } else if (/^SALDO AKHIR\b/.test(upper)) {
      const moneyMatches = [...line.text.matchAll(MONEY_TOKEN_REGEX)];
      const last = moneyMatches[moneyMatches.length - 1]?.[0];
      if (last) {
        const parsed = parseExactIdrMoney(last);
        if (parsed) summary.closingBalanceMinor = parsed.amountMinor;
      }
    } else if (/\bMUTASI\s+CR\b/.test(upper)) {
      const parsed = parseSummaryLineCountAndAmount(line.text);
      if (parsed.amountMinor !== null) {
        summary.expectedCreditTotal = parsed.amountMinor;
        summary.expectedCreditCents = parsed.cents;
      }
      if (parsed.count !== null) summary.expectedCreditCount = parsed.count;
    } else if (/\bMUTASI\s+DB\b/.test(upper)) {
      const parsed = parseSummaryLineCountAndAmount(line.text);
      if (parsed.amountMinor !== null) {
        summary.expectedDebitTotal = parsed.amountMinor;
        summary.expectedDebitCents = parsed.cents;
      }
      if (parsed.count !== null) summary.expectedDebitCount = parsed.count;
    }
  }

  return summary;
}

function isSummaryBlockStart(text: string): boolean {
  const upper = text.toUpperCase();
  return /^(?:SALDO AWAL|SALDO AKHIR|MUTASI\s+(?:CR|DB))\b/.test(upper);
}

interface ExtractedAmountAndDesc {
  amountMinor: number | null;
  cents: number;
  direction: "DB" | "CR" | null;
  firstLineDesc: string;
}

function extractAmountFromTransactionLine(restAfterDate: string): ExtractedAmountAndDesc {
  const tailRegex = new RegExp(
    `(?:\\s+|^)(${MONEY_TOKEN_REGEX.source})\\s*(DB|CR)?(?:\\s+(?:${MONEY_TOKEN_REGEX.source}))?\\s*$`,
    "i",
  );
  const match = tailRegex.exec(restAfterDate);
  if (!match) {
    return {
      amountMinor: null,
      cents: 0,
      direction: null,
      firstLineDesc: restAfterDate.trim(),
    };
  }

  const parsed = parseExactIdrMoney(match[1]!);
  const direction = match[2]
    ? (match[2].toUpperCase() as "DB" | "CR")
    : "CR";
  const firstLineDesc = restAfterDate.slice(0, match.index).trim();

  return {
    amountMinor: parsed?.amountMinor ?? null,
    cents: parsed?.cents ?? 0,
    direction,
    firstLineDesc,
  };
}

function classifyPdfTransfer(
  description: string,
  isDebit: boolean,
): { type: TransactionType; transferHint: string | null; reviewIssue: string | null } {
  const upper = description.toUpperCase();
  const isFee = /\bBIAYA\s+(?:TXN|TRANSAKSI|ADM|ADMIN|TRANSFER)\b/.test(upper);
  const mentionsTransfer =
    /\b(?:TRSF|TRANSFER|PEMINDAHAN\s+DANA|BI-FAST|RTGS|SKN)\b/.test(upper) && !isFee;

  if (!isDebit) {
    if (mentionsTransfer) {
      return {
        type: "MONEY_IN",
        transferHint: "Kemungkinan transfer masuk",
        reviewIssue: IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE,
      };
    }
    return { type: "MONEY_IN", transferHint: null, reviewIssue: null };
  }

  if (/\b(?:TARIKAN ATM|TARIK TUNAI)\b/.test(upper)) {
    return {
      type: "TRANSFER",
      transferHint: "Tarik tunai ATM ke Dompet Tunai",
      reviewIssue: "Tarik tunai ATM umumnya berupa pindah dana ke dompet tunai.",
    };
  }

  const isOutgoingTransfer =
    mentionsTransfer || /\b(?:TARIKAN ATM|TARIK TUNAI)\b/.test(upper);

  if (isOutgoingTransfer) {
    return {
      type: "TRANSFER",
      transferHint: "Kemungkinan transfer keluar",
      reviewIssue: "Periksa apakah mutasi ini transfer ke dompet milik sendiri.",
    };
  }

  return { type: "MONEY_OUT", transferHint: null, reviewIssue: null };
}

function isPasswordError(error: unknown): { isPassword: boolean; code: number | null } {
  if (!error || typeof error !== "object") return { isPassword: false, code: null };
  const errObj = error as { name?: unknown; code?: unknown; message?: unknown };
  const name = typeof errObj.name === "string" ? errObj.name : "";
  const msg = typeof errObj.message === "string" ? errObj.message : "";
  if (name === "PasswordException" || /password/i.test(msg)) {
    return {
      isPassword: true,
      code: typeof errObj.code === "number" ? errObj.code : null,
    };
  }
  return { isPassword: false, code: null };
}

export async function parsePdfBuffer(
  buffer: Uint8Array | Buffer,
  password?: string,
): Promise<{
  rows: ParsedDraftRow[];
  periodLabel: string | null;
  pageCount: number;
  checksum: ChecksumSummary | null;
  skippedOpeningBalanceRows: number;
  warnings: string[];
}> {
  const bytesCopy = Uint8Array.from(buffer);
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;

  try {
    pdf = await getDocumentProxy(
      bytesCopy,
      password !== undefined ? { password } : undefined,
    );
  } catch (error) {
    const pw = isPasswordError(error);
    if (pw.isPassword) {
      if (password === undefined || pw.code === PasswordResponses.NEED_PASSWORD) {
        throw new ImportParseError(
          "PASSWORD_REQUIRED",
          "Berkas PDF dilindungi kata sandi. Masukkan kata sandi untuk membukanya.",
        );
      }
      throw new ImportParseError(
        "INVALID_PASSWORD",
        "Kata sandi PDF salah. Periksa kembali lalu coba lagi.",
      );
    }
    throw new ImportParseError("CORRUPT_FILE", "Berkas PDF tidak dapat dibaca atau korup.");
  }

  try {
    const pageCount = pdf.numPages;
    if (pageCount === 0) {
      throw new ImportParseError("EMPTY_FILE", "Berkas PDF tidak memiliki halaman.");
    }
    if (pageCount > MAX_PDF_PAGES) {
      throw new ImportParseError(
        "PAGE_LIMIT_EXCEEDED",
        `Jumlah halaman PDF (${pageCount}) melebihi batas maksimum ${MAX_PDF_PAGES} halaman.`,
        { maxPages: MAX_PDF_PAGES, actualPages: pageCount },
      );
    }

    const [inspection, extracted] = await Promise.all([
      inspectPages(pdf),
      extractTextItems(pdf),
    ]);

    const visibleTextChars = inspection.pages.reduce(
      (sum, page) => sum + Math.max(0, page.textLength - page.invisibleTextLength),
      0,
    );
    const totalImages = inspection.pages.reduce((sum, page) => sum + page.imageCount, 0);
    const maxCoverage = inspection.pages.reduce(
      (max, page) => Math.max(max, page.imageCoverage),
      0,
    );

    if (
      visibleTextChars < 30 ||
      (totalImages > 0 && visibleTextChars / pageCount < 25 && maxCoverage > 0.2)
    ) {
      throw new ImportParseError(
        "NEEDS_OCR",
        "PDF ini tampak seperti hasil scan tanpa lapisan teks yang memadai dan memerlukan jalur OCR.",
      );
    }

    const allLines: PdfLine[] = [];
    for (let i = 0; i < extracted.items.length; i += 1) {
      const pageItems = extracted.items[i] ?? [];
      allLines.push(...reconstructPageLines(pageItems, i + 1));
    }

    const { periodLabel, year: periodYear } = extractPeriodInfo(allLines);
    const resolvedYear = periodYear ?? new Date().getUTCFullYear();
    const footerSummary = parseFooterSummary(allLines);

    interface RawTxBlock {
      pageNumber: number;
      dateToken: string;
      firstRest: string;
      lines: string[];
    }

    const blocks: RawTxBlock[] = [];
    let currentBlock: RawTxBlock | null = null;
    let inSummaryFooter = false;
    let skippedOpeningBalanceRows = 0;

    for (const line of allLines) {
      if (isSkippableLine(line.text)) continue;

      if (isSummaryBlockStart(line.text)) {
        if (/^SALDO AKHIR\b/i.test(line.text) || /^MUTASI\s+(?:CR|DB)\b/i.test(line.text)) {
          inSummaryFooter = true;
          currentBlock = null;
        }
        continue;
      }

      if (inSummaryFooter) continue;

      const dateMatch = ROW_START_DATE_REGEX.exec(line.text);
      if (dateMatch) {
        const dateToken = dateMatch[1]!;
        const rest = dateMatch[2]!.trim();
        if (/^SALDO AWAL\b/i.test(rest)) {
          skippedOpeningBalanceRows += 1;
          currentBlock = null;
          continue;
        }
        currentBlock = {
          pageNumber: line.pageNumber,
          dateToken,
          firstRest: rest,
          lines: [line.text],
        };
        blocks.push(currentBlock);
        continue;
      }

      if (currentBlock) {
        currentBlock.lines.push(line.text);
      }
    }

    const drafts: ParsedDraftRow[] = [];
    let parsedCreditCount = 0;
    let parsedCreditCents = 0;
    let parsedDebitCount = 0;
    let parsedDebitCents = 0;

    for (let i = 0; i < blocks.length; i += 1) {
      const block = blocks[i]!;
      const occurredAt = normalizeJakartaDate(block.dateToken, resolvedYear);
      let extractedAmount = extractAmountFromTransactionLine(block.firstRest);

      const continuationDesc: string[] = [];
      for (const extraLine of block.lines.slice(1)) {
        if (extractedAmount.amountMinor === null) {
          const fallbackAmount = extractAmountFromTransactionLine(extraLine);
          if (fallbackAmount.amountMinor !== null) {
            extractedAmount = fallbackAmount;
            if (fallbackAmount.firstLineDesc) {
              continuationDesc.push(fallbackAmount.firstLineDesc);
            }
            continue;
          }
        }
        continuationDesc.push(extraLine);
      }

      const descriptionParts = [extractedAmount.firstLineDesc, ...continuationDesc]
        .map((part) => part.replace(/\s+/g, " ").trim())
        .filter(Boolean);
      const description = descriptionParts.join(" · ") || "Transaksi e-Statement";

      const isDebit = extractedAmount.direction === "DB";
      const classified = classifyPdfTransfer(description, isDebit);
      const issues: string[] = [];

      if (!occurredAt) {
        issues.push("Tanggal transaksi tidak valid.");
      }
      if (extractedAmount.amountMinor === null || extractedAmount.amountMinor <= 0) {
        issues.push("Nominal mutasi tidak dapat dibaca.");
      }
      if (classified.reviewIssue) {
        issues.push(classified.reviewIssue);
      }

      let reviewStatus: ParsedDraftRow["reviewStatus"];
      let included: boolean;
      if (!occurredAt || extractedAmount.amountMinor === null || extractedAmount.amountMinor <= 0) {
        reviewStatus = "INVALID";
        included = false;
      } else if (classified.reviewIssue) {
        reviewStatus = "NEEDS_REVIEW";
        included = false;
      } else {
        reviewStatus = "READY";
        included = true;
      }

      if (extractedAmount.amountMinor !== null && extractedAmount.amountMinor > 0) {
        if (isDebit) {
          parsedDebitCount += 1;
          parsedDebitCents += extractedAmount.cents;
        } else {
          parsedCreditCount += 1;
          parsedCreditCents += extractedAmount.cents;
        }
      }

      const suggestion = suggestCategory(description, classified.type);
      const ordinal = i + 1;

      drafts.push({
        sourceOrdinal: ordinal,
        sourceLocation: `Hal ${block.pageNumber} · #${ordinal}`,
        rawData: {
          page: String(block.pageNumber),
          tanggal: block.dateToken,
          arah: isDebit ? "DB" : "CR",
          keterangan: description,
        },
        rawSnippet: block.lines.join("\n"),
        occurredAt,
        amountMinor: extractedAmount.amountMinor,
        currencyCode: "IDR",
        type: classified.type,
        description,
        sourceStatus: "SETTLED",
        reviewStatus,
        included,
        issues,
        suggestedCategory: suggestion.category,
        categoryConfidence: suggestion.category ? suggestion.confidence : null,
        suggestedTransferHint: classified.transferHint,
      });
    }

    const hasExpectedFooter =
      footerSummary.expectedDebitCents !== null ||
      footerSummary.expectedCreditCents !== null ||
      footerSummary.expectedDebitCount !== null ||
      footerSummary.expectedCreditCount !== null;

    const checksum: ChecksumSummary | null = hasExpectedFooter
      ? {
          matched:
            (footerSummary.expectedDebitCents === null ||
              parsedDebitCents === footerSummary.expectedDebitCents) &&
            (footerSummary.expectedCreditCents === null ||
              parsedCreditCents === footerSummary.expectedCreditCents) &&
            (footerSummary.expectedDebitCount === null ||
              parsedDebitCount === footerSummary.expectedDebitCount) &&
            (footerSummary.expectedCreditCount === null ||
              parsedCreditCount === footerSummary.expectedCreditCount),
          expectedCreditCount: footerSummary.expectedCreditCount,
          parsedCreditCount,
          expectedCreditTotal: footerSummary.expectedCreditTotal,
          parsedCreditTotal: parsedCreditCents / 100,
          expectedDebitCount: footerSummary.expectedDebitCount,
          parsedDebitCount,
          expectedDebitTotal: footerSummary.expectedDebitTotal,
          parsedDebitTotal: parsedDebitCents / 100,
          openingBalanceMinor: footerSummary.openingBalanceMinor,
          closingBalanceMinor: footerSummary.closingBalanceMinor,
        }
      : null;

    const warnings: string[] = [];
    if (checksum && !checksum.matched) {
      warnings.push(
        "Total mutasi hasil baca tidak sepenuhnya cocok dengan ringkasan footer dokumen. Periksa baris draft sebelum menyimpan.",
      );
    }

    return {
      rows: drafts,
      periodLabel,
      pageCount,
      checksum,
      skippedOpeningBalanceRows,
      warnings,
    };
  } finally {
    await pdf.loadingTask.destroy();
  }
}
