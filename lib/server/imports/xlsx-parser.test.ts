import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  ImportParseError,
  parseStatementFile,
  parseXlsxBuffer,
} from "./index";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function colName(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

interface SyntheticCell {
  value?: string | number;
  formula?: string;
  styleIndex?: number;
  type?: "s" | "inlineStr" | "n";
}

function buildSyntheticXlsx(
  rows: SyntheticCell[][],
  options: {
    extraEntries?: Record<string, Uint8Array>;
    contentTypeOverride?: string;
  } = {},
): Uint8Array {
  const sharedStrings: string[] = [];
  const sharedIndex = new Map<string, number>();

  const getSharedId = (text: string): number => {
    const existing = sharedIndex.get(text);
    if (existing !== undefined) return existing;
    const id = sharedStrings.length;
    sharedStrings.push(text);
    sharedIndex.set(text, id);
    return id;
  };

  const rowXmls = rows.map((cells, rIdx) => {
    const rowNum = rIdx + 1;
    const cellXmls = cells.map((cell, cIdx) => {
      const ref = `${colName(cIdx)}${rowNum}`;
      const styleAttr = cell.styleIndex !== undefined ? ` s="${cell.styleIndex}"` : "";

      if (cell.formula !== undefined) {
        const cached =
          cell.value !== undefined ? `<v>${escapeXml(String(cell.value))}</v>` : "";
        return `<c r="${ref}"${styleAttr}><f>${escapeXml(cell.formula)}</f>${cached}</c>`;
      }

      if (cell.type === "inlineStr") {
        return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${escapeXml(String(cell.value ?? ""))}</t></is></c>`;
      }

      if (typeof cell.value === "string") {
        const sId = getSharedId(cell.value);
        return `<c r="${ref}" t="s"${styleAttr}><v>${sId}</v></c>`;
      }

      return `<c r="${ref}"${styleAttr}><v>${cell.value ?? 0}</v></c>`;
    });

    return `<row r="${rowNum}">${cellXmls.join("")}</row>`;
  });

  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">
${sharedStrings.map((s) => `<si><t>${escapeXml(s)}</t></si>`).join("")}
</sst>`;

  // xf 0 = General, xf 1 = Standard Date numFmtId 14 (yyyy-mm-dd)
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cellXfs count="2">
    <xf numFmtId="0"/>
    <xf numFmtId="14"/>
  </cellXfs>
</styleSheet>`;

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXmls.join("")}</sheetData>
</worksheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Mutasi" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

  const contentTypesXml =
    options.contentTypeOverride ??
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
</Types>`;

  return zipSync({
    "[Content_Types].xml": strToU8(contentTypesXml),
    "xl/workbook.xml": strToU8(workbookXml),
    "xl/_rels/workbook.xml.rels": strToU8(relsXml),
    "xl/sharedStrings.xml": strToU8(sharedStringsXml),
    "xl/styles.xml": strToU8(stylesXml),
    "xl/worksheets/sheet1.xml": strToU8(sheetXml),
    ...options.extraEntries,
  });
}

describe("xlsx-parser", () => {
  it("parses valid XLSX with shifted header, Excel serial dates, inline strings, and cached formulas", async () => {
    // Excel serial 46331 = 2026-11-05 (1900 date system)
    const buffer = buildSyntheticXlsx([
      [{ value: "Laporan Mutasi Sintetis" }],
      [{ value: "Tanggal" }, { value: "Keterangan" }, { value: "Debit" }, { value: "Kredit" }],
      [
        { value: 46331, styleIndex: 1 },
        { value: "Warung Kopi Sintetis", type: "inlineStr" },
        { formula: "40000+5000", value: 45000 },
        { value: "" },
      ],
      [
        { value: "2026-11-06" },
        { value: "Honor Proyek Sintetis" },
        { value: "" },
        { value: 1500000 },
      ],
      [
        { value: "2026-11-07" },
        { value: "Formula Tanpa Cache" },
        { formula: "10000+2000" },
        { value: "" },
      ],
    ]);

    const result = await parseStatementFile({
      buffer,
      fileName: "mutasi-nov.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });

    expect(result.sourceFormat).toBe("XLSX");
    expect(result.rows).toHaveLength(3);

    expect(result.rows[0]!.occurredAt).toBe("2026-11-05");
    expect(result.rows[0]!.description).toBe("Warung Kopi Sintetis");
    expect(result.rows[0]!.amountMinor).toBe(45_000);
    expect(result.rows[0]!.type).toBe("MONEY_OUT");
    expect(result.rows[0]!.reviewStatus).toBe("READY");

    expect(result.rows[1]!.occurredAt).toBe("2026-11-06");
    expect(result.rows[1]!.amountMinor).toBe(1_500_000);
    expect(result.rows[1]!.type).toBe("MONEY_IN");
    expect(result.rows[1]!.suggestedCategory).toBe("income");

    // Uncached formula must NOT be evaluated and becomes INVALID.
    expect(result.rows[2]!.amountMinor).toBeNull();
    expect(result.rows[2]!.reviewStatus).toBe("INVALID");
    expect(result.rows[2]!.included).toBe(false);
  });

  it("parses large valid XLSX up to 1,200 rows cleanly", () => {
    const rows: SyntheticCell[][] = [
      [{ value: "Tanggal" }, { value: "Keterangan" }, { value: "Nominal" }],
    ];
    for (let i = 0; i < 1_200; i += 1) {
      rows.push([
        { value: "2026-11-01" },
        { value: `Item Sintetis ${i + 1}` },
        { value: 15000 + i },
      ]);
    }

    const parsed = parseXlsxBuffer(buildSyntheticXlsx(rows));
    expect(parsed.rows).toHaveLength(1_200);
    expect(parsed.rows[1199]!.amountMinor).toBe(16_199);
  });

  it("rejects .xlsm extension and workbooks containing vbaProject.bin or macroEnabled content type", async () => {
    const zipBytes = buildSyntheticXlsx([
      [{ value: "Tanggal" }, { value: "Keterangan" }, { value: "Nominal" }],
      [{ value: "2026-11-01" }, { value: "Test" }, { value: 10000 }],
    ]);

    try {
      await parseStatementFile({ buffer: zipBytes, fileName: "berbahaya.xlsm" });
      expect.unreachable("Should throw MACRO_REJECTED");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("MACRO_REJECTED");
    }

    const withVba = buildSyntheticXlsx(
      [
        [{ value: "Tanggal" }, { value: "Keterangan" }, { value: "Nominal" }],
        [{ value: "2026-11-01" }, { value: "Test" }, { value: 10000 }],
      ],
      { extraEntries: { "xl/vbaProject.bin": strToU8("fake-vba") } },
    );
    try {
      parseXlsxBuffer(withVba);
      expect.unreachable("Should throw MACRO_REJECTED");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("MACRO_REJECTED");
    }

    const withMacroContentType = buildSyntheticXlsx(
      [[{ value: "Tanggal" }, { value: "Keterangan" }, { value: "Nominal" }]],
      {
        contentTypeOverride:
          '<?xml version="1.0"?><Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/></Types>',
      },
    );
    try {
      parseXlsxBuffer(withMacroContentType);
      expect.unreachable("Should throw MACRO_REJECTED");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("MACRO_REJECTED");
    }
  });

  it("rejects XLSX exceeding 5,000 rows", () => {
    const rows: SyntheticCell[][] = [
      [{ value: "Tanggal" }, { value: "Keterangan" }, { value: "Nominal" }],
    ];
    for (let i = 0; i < 5_001; i += 1) {
      rows.push([
        { value: "2026-11-01" },
        { value: `Baris ${i + 1}` },
        { value: 5000 },
      ]);
    }
    try {
      parseXlsxBuffer(buildSyntheticXlsx(rows));
      expect.unreachable("Should throw ROW_LIMIT_EXCEEDED");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("ROW_LIMIT_EXCEEDED");
    }
  });
});
