import { mapTabularRowsToDrafts } from "./normalize";
import { ImportParseError, type ParsedDraftRow } from "./types";

function detectCsvDelimiter(text: string): "," | ";" {
  let inQuotes = false;
  let commaCount = 0;
  let semicolonCount = 0;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && (ch === "\n" || ch === "\r")) {
      if (commaCount > 0 || semicolonCount > 0) break;
      continue;
    }
    if (!inQuotes) {
      if (ch === ",") commaCount += 1;
      else if (ch === ";") semicolonCount += 1;
    }
  }

  return semicolonCount > commaCount ? ";" : ",";
}

/** Parses RFC-4180 CSV with BOM stripping, auto delimiter (,/;), and multi-line quoted cells. */
export function parseCsvRecords(rawText: string): string[][] {
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  if (!text.trim()) return [];

  const delimiter = detectCsvDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let fieldStart = true;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (fieldStart && ch === '"') {
      inQuotes = true;
      fieldStart = false;
      continue;
    }

    if (ch === delimiter) {
      row.push(cell);
      cell = "";
      fieldStart = true;
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      fieldStart = true;
      continue;
    }

    cell += ch;
    fieldStart = false;
  }

  if (inQuotes) {
    throw new ImportParseError("CORRUPT_FILE", "Format CSV rusak: tanda kutip tidak tertutup.");
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

export function parseCsvBuffer(buffer: Uint8Array | Buffer): {
  rows: ParsedDraftRow[];
  warnings: string[];
} {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  const records = parseCsvRecords(text);
  return mapTabularRowsToDrafts(records);
}
