import { createHash } from "node:crypto";
import { ImportParseError, type ImportSourceFormat } from "./types";

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
export const MAX_SPREADSHEET_ROWS = 5_000;
export const MAX_PDF_PAGES = 25;

const MACRO_EXTENSIONS = new Set([".xlsm", ".xltm", ".xlam", ".xlsb"]);
const SUPPORTED_EXTENSIONS = new Set([".csv", ".xlsx", ".pdf"]);

const CSV_MIME_TYPES = new Set([
  "text/csv",
  "application/csv",
  "text/plain",
  "application/vnd.ms-excel",
]);

const XLSX_MIME_TYPES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/zip",
]);

const PDF_MIME_TYPES = new Set(["application/pdf", "application/x-pdf"]);

const MACRO_MIME_SUBSTRINGS = ["macroenabled", "ms-excel.sheet.macro"];

export function sha256Hex(buffer: Uint8Array | Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function getExtension(fileName: string): string {
  const clean = fileName.trim().toLowerCase();
  const dot = clean.lastIndexOf(".");
  return dot >= 0 ? clean.slice(dot) : "";
}

function startsWithBytes(bytes: Uint8Array, prefix: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + prefix.length) return false;
  for (let i = 0; i < prefix.length; i += 1) {
    if (bytes[offset + i] !== prefix[i]) return false;
  }
  return true;
}

function hasPdfMagic(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 16);
  const head = Buffer.from(bytes.subarray(0, limit)).toString("latin1");
  return head.includes("%PDF-");
}

function hasZipMagic(bytes: Uint8Array): boolean {
  return (
    startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWithBytes(bytes, [0x50, 0x4b, 0x05, 0x06])
  );
}

function hasOleMagic(bytes: Uint8Array): boolean {
  return startsWithBytes(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
}

function containsOleMacroMarkers(bytes: Uint8Array): boolean {
  const probe = Buffer.from(bytes.subarray(0, Math.min(bytes.length, 256 * 1024))).toString("latin1");
  return /_VBA_PROJECT|vbaProject|Macros/i.test(probe);
}

function hasNullBytes(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 4096);
  for (let i = 0; i < limit; i += 1) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

export function detectAndValidateFormat(params: {
  buffer: Uint8Array | Buffer;
  fileName: string;
  mimeType?: string | null;
}): ImportSourceFormat {
  const bytes =
    params.buffer instanceof Uint8Array ? params.buffer : new Uint8Array(params.buffer);

  if (bytes.byteLength === 0) {
    throw new ImportParseError("EMPTY_FILE", "Berkas kosong dan tidak memiliki data.");
  }

  if (bytes.byteLength > MAX_IMPORT_BYTES) {
    throw new ImportParseError(
      "FILE_TOO_LARGE",
      "Ukuran berkas melebihi batas maksimum 10 MiB.",
      { maxBytes: MAX_IMPORT_BYTES, actualBytes: bytes.byteLength },
    );
  }

  const ext = getExtension(params.fileName);
  const normalizedMime = params.mimeType?.split(";")[0]?.trim().toLowerCase() ?? "";

  if (
    MACRO_EXTENSIONS.has(ext) ||
    MACRO_MIME_SUBSTRINGS.some((needle) => normalizedMime.includes(needle))
  ) {
    throw new ImportParseError(
      "MACRO_REJECTED",
      "Workbook bermakro tidak didukung demi keamanan.",
    );
  }

  if (hasOleMagic(bytes) && containsOleMacroMarkers(bytes)) {
    throw new ImportParseError(
      "MACRO_REJECTED",
      "Dokumen mengandung makro OLE yang tidak diizinkan.",
    );
  }

  if (!SUPPORTED_EXTENSIONS.has(ext)) {
    throw new ImportParseError(
      "UNSUPPORTED_FORMAT",
      "Format berkas belum didukung. Gunakan CSV, XLSX, atau PDF teks.",
      { extension: ext || null },
    );
  }

  const hasExplicitMime = normalizedMime !== "" && normalizedMime !== "application/octet-stream";

  if (ext === ".pdf") {
    if (hasExplicitMime && !PDF_MIME_TYPES.has(normalizedMime)) {
      throw new ImportParseError(
        "UNSUPPORTED_FORMAT",
        "Tipe MIME berkas tidak cocok dengan ekstensi PDF.",
      );
    }
    if (!hasPdfMagic(bytes)) {
      throw new ImportParseError(
        "UNSUPPORTED_FORMAT",
        "Isi berkas bukan PDF yang valid.",
      );
    }
    return "PDF";
  }

  if (ext === ".xlsx") {
    if (hasExplicitMime && !XLSX_MIME_TYPES.has(normalizedMime)) {
      throw new ImportParseError(
        "UNSUPPORTED_FORMAT",
        "Tipe MIME berkas tidak cocok dengan ekstensi XLSX.",
      );
    }
    if (!hasZipMagic(bytes)) {
      throw new ImportParseError(
        "UNSUPPORTED_FORMAT",
        "Isi berkas bukan arsip XLSX yang valid.",
      );
    }
    return "XLSX";
  }

  if (hasExplicitMime && !CSV_MIME_TYPES.has(normalizedMime)) {
    throw new ImportParseError(
      "UNSUPPORTED_FORMAT",
      "Tipe MIME berkas tidak cocok dengan ekstensi CSV.",
    );
  }
  if (hasPdfMagic(bytes) || hasZipMagic(bytes) || hasOleMagic(bytes) || hasNullBytes(bytes)) {
    throw new ImportParseError(
      "UNSUPPORTED_FORMAT",
      "Isi berkas biner tidak cocok dengan format CSV teks.",
    );
  }

  return "CSV";
}

/** Neutralizes spreadsheet formula triggers while preserving pure negative numbers. */
export function neutralizeCsvCell(value: string): string {
  if (/^\s*-\d+(?:[.,]\d+)*\s*$/.test(value)) {
    return value;
  }
  if (/^\s*[=+\-@]/.test(value)) {
    return `'${value}`;
  }
  return value;
}
