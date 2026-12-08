import { unzipSync } from "fflate";
import { excelSerialToJakartaDate, mapTabularRowsToDrafts } from "./normalize";
import { ImportParseError, type ParsedDraftRow } from "./types";

const MAX_ZIP_ENTRIES = 500;
const MAX_UNZIPPED_BYTES = 50 * 1024 * 1024;

const EXCEL_STANDARD_DATE_FMT_IDS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47,
]);

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&amp;/g, "&");
}

function assertSafeXml(xml: string): void {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new ImportParseError(
      "CORRUPT_FILE",
      "Dokumen XML mengandung deklarasi entitas yang tidak diizinkan.",
    );
  }
}

function decodeUtf8(bytes: Uint8Array | undefined): string {
  if (!bytes) return "";
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  assertSafeXml(text);
  return text;
}

function parseSharedStrings(xml: string): string[] {
  if (!xml) return [];
  const strings: string[] = [];
  for (const siMatch of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    const parts: string[] = [];
    for (const tMatch of siMatch[1]!.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
      parts.push(decodeXmlEntities(tMatch[1]!));
    }
    strings.push(parts.join(""));
  }
  return strings;
}

function isDateFormatCode(code: string): boolean {
  const cleaned = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  return /[ymdhs]/i.test(cleaned) && !/[#0?]/.test(cleaned.replace(/\.0+/, ""));
}

function parseDateStyleIndices(stylesXml: string): Set<number> {
  const dateXfIndices = new Set<number>();
  if (!stylesXml) return dateXfIndices;

  const customDateFmtIds = new Set<number>();
  for (const numFmtMatch of stylesXml.matchAll(/<numFmt\b([^>]*)\/?>/g)) {
    const attrs = numFmtMatch[1] ?? "";
    const id = Number(/numFmtId="(\d+)"/.exec(attrs)?.[1] ?? "-1");
    const code = decodeXmlEntities(/formatCode="([^"]*)"/.exec(attrs)?.[1] ?? "");
    if (id >= 0 && isDateFormatCode(code)) {
      customDateFmtIds.add(id);
    }
  }

  const cellXfsMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml);
  if (!cellXfsMatch) return dateXfIndices;

  let xfIndex = 0;
  for (const xfMatch of cellXfsMatch[1]!.matchAll(/<xf\b([^>]*)(?:\/>|>[\s\S]*?<\/xf>)/g)) {
    const attrs = xfMatch[1] ?? "";
    const fmtId = Number(/numFmtId="(\d+)"/.exec(attrs)?.[1] ?? "-1");
    if (EXCEL_STANDARD_DATE_FMT_IDS.has(fmtId) || customDateFmtIds.has(fmtId)) {
      dateXfIndices.add(xfIndex);
    }
    xfIndex += 1;
  }

  return dateXfIndices;
}

function resolveFirstWorksheetPath(
  files: Record<string, Uint8Array>,
): string | null {
  const workbookXml = decodeUtf8(files["xl/workbook.xml"]);
  const relsXml = decodeUtf8(files["xl/_rels/workbook.xml.rels"]);

  if (workbookXml && relsXml) {
    const firstSheetMatch = /<sheet\b[^>]*r:id="([^"]+)"/i.exec(workbookXml);
    const rId = firstSheetMatch?.[1];
    if (rId) {
      const relRegex = new RegExp(
        `<Relationship\\b[^>]*Id="${rId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*Target="([^"]+)"`,
      );
      const target = relRegex.exec(relsXml)?.[1];
      if (target) {
        const normalized = target.replace(/^\/+/, "");
        const fullPath = normalized.startsWith("xl/") ? normalized : `xl/${normalized}`;
        if (files[fullPath]) return fullPath;
      }
    }
  }

  if (files["xl/worksheets/sheet1.xml"]) return "xl/worksheets/sheet1.xml";
  const fallback = Object.keys(files).find((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name));
  return fallback ?? null;
}

function columnLettersToIndex(letters: string): number {
  let index = 0;
  for (let i = 0; i < letters.length; i += 1) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  return index - 1;
}

function extractInlineText(innerXml: string): string {
  const parts: string[] = [];
  for (const tMatch of innerXml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
    parts.push(decodeXmlEntities(tMatch[1]!));
  }
  return parts.join("");
}

function parseWorksheetRows(
  sheetXml: string,
  sharedStrings: readonly string[],
  dateStyleIndices: ReadonlySet<number>,
): string[][] {
  const rows: string[][] = [];

  for (const rowMatch of sheetXml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    let fallbackCol = 0;

    for (const cellMatch of rowMatch[2]!.matchAll(/<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cellMatch[1] ?? "";
      const inner = cellMatch[2] ?? "";
      const refLetters = /\br="([A-Z]+)\d+"/i.exec(attrs)?.[1];
      const colIndex = refLetters ? columnLettersToIndex(refLetters.toUpperCase()) : fallbackCol;
      fallbackCol = colIndex + 1;

      const cellType = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? "";
      const styleAttr = /\bs="(\d+)"/.exec(attrs)?.[1];
      const styleIdx = styleAttr !== undefined ? Number(styleAttr) : -1;
      const hasFormula = /<f\b/.test(inner);
      const cachedValueMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);

      let value = "";
      if (cellType === "s" && cachedValueMatch) {
        value = sharedStrings[Number(cachedValueMatch[1])] ?? "";
      } else if (cellType === "inlineStr") {
        value = extractInlineText(inner);
      } else if (cellType === "e") {
        value = "";
      } else if (cellType === "b" && cachedValueMatch) {
        value = cachedValueMatch[1] === "1" ? "TRUE" : "FALSE";
      } else if (cachedValueMatch) {
        const rawVal = decodeXmlEntities(cachedValueMatch[1]!);
        if (dateStyleIndices.has(styleIdx) && /^\d+(?:\.\d+)?$/.test(rawVal)) {
          value = excelSerialToJakartaDate(Number(rawVal)) ?? rawVal;
        } else {
          value = rawVal;
        }
      } else if (hasFormula) {
        // Never execute formulas; uncached formula cells remain blank for row review.
        value = "";
      }

      if (colIndex >= 0 && colIndex < 256) {
        cells[colIndex] = value;
      }
    }

    if (cells.length > 0) {
      rows.push(Array.from({ length: cells.length }, (_, idx) => cells[idx] ?? ""));
    }
  }

  return rows;
}

export function parseXlsxBuffer(buffer: Uint8Array | Buffer): {
  rows: ParsedDraftRow[];
  warnings: string[];
} {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let entries: Record<string, Uint8Array>;
  let entryCount = 0;
  let totalUnzipped = 0;

  try {
    entries = unzipSync(bytes, {
      filter(file) {
        entryCount += 1;
        totalUnzipped += file.originalSize;
        if (entryCount > MAX_ZIP_ENTRIES || totalUnzipped > MAX_UNZIPPED_BYTES) {
          throw new ImportParseError(
            "CORRUPT_FILE",
            "Arsip XLSX terlalu besar atau korup untuk diproses dengan aman.",
          );
        }
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ImportParseError) throw error;
    throw new ImportParseError("CORRUPT_FILE", "Berkas XLSX tidak dapat dibaca atau korup.");
  }

  const entryNames = Object.keys(entries);
  if (
    entryNames.some(
      (name) => /vbaProject\.bin$/i.test(name) || /^xl\/macrosheets\//i.test(name),
    )
  ) {
    throw new ImportParseError(
      "MACRO_REJECTED",
      "Workbook bermakro tidak didukung demi keamanan.",
    );
  }

  const contentTypesXml = decodeUtf8(entries["[Content_Types].xml"]);
  if (/macroEnabled|vbaProject/i.test(contentTypesXml)) {
    throw new ImportParseError(
      "MACRO_REJECTED",
      "Workbook bermakro tidak didukung demi keamanan.",
    );
  }

  const sheetPath = resolveFirstWorksheetPath(entries);
  if (!sheetPath || !entries[sheetPath]) {
    throw new ImportParseError("CORRUPT_FILE", "Worksheet tidak ditemukan dalam berkas XLSX.");
  }

  const sharedStrings = parseSharedStrings(decodeUtf8(entries["xl/sharedStrings.xml"]));
  const dateStyleIndices = parseDateStyleIndices(decodeUtf8(entries["xl/styles.xml"]));
  const sheetXml = decodeUtf8(entries[sheetPath]);
  const rows = parseWorksheetRows(sheetXml, sharedStrings, dateStyleIndices);

  return mapTabularRowsToDrafts(rows);
}
