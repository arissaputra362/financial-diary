import { describe, expect, it } from "vitest";
import {
  institutionMatchesQuery,
  normalizeInstitutionName,
  rankInstitutionsByQuery,
} from "./institution-name";

describe("institution-name search and abbreviations", () => {
  it("matches popular Indonesian bank abbreviations against official OJK names", () => {
    const cases: Array<[string, string]> = [
      ["PT BANK CENTRAL ASIA Tbk", "BCA"],
      ["PT BANK RAKYAT INDONESIA (PERSERO) Tbk", "bri"],
      ["PT BANK NEGARA INDONESIA (PERSERO) Tbk", "bni"],
      ["PT BANK TABUNGAN NEGARA (PERSERO) Tbk", "btn"],
      ["PT BANK SYARIAH INDONESIA Tbk", "bsi"],
      ["PT BANK PAN INDONESIA Tbk", "Panin"],
      ["PT BANK SMBC INDONESIA, Tbk", "jenius"],
      ["PT BANK SMBC INDONESIA, Tbk", "BTPN"],
      ["PT BANK KB INDONESIA Tbk", "Bukopin"],
      ["PT BANK DIGITAL BCA", "blu"],
      ["PT BANK NEO COMMERCE Tbk", "bnc"],
      ["PT SUPER BANK INDONESIA", "superbank"],
      ["PT BPD JAWA BARAT DAN BANTEN Tbk", "bjb"],
      ["PT BPD JAWA TIMUR Tbk", "bank jatim"],
    ];

    for (const [officialName, query] of cases) {
      expect(
        institutionMatchesQuery(normalizeInstitutionName(officialName), query),
        `${query} should match ${officialName}`,
      ).toBe(true);
    }
  });

  it("ranks PT BANK CENTRAL ASIA Tbk first when searching BCA", () => {
    const rows = [
      { name: "PT BANK BCA SYARIAH" },
      { name: "PT BANK CENTRAL ASIA Tbk" },
      { name: "PT BANK DIGITAL BCA" },
      { name: "PT BANK MANDIRI (PERSERO) Tbk" },
    ];

    const ranked = rankInstitutionsByQuery(rows, "bca");
    expect(ranked.map((row) => row.name)).toEqual([
      "PT BANK CENTRAL ASIA Tbk",
      "PT BANK BCA SYARIAH",
      "PT BANK DIGITAL BCA",
    ]);
  });

  it("still matches custom institutions by acronym or substring", () => {
    const customName = normalizeInstitutionName("Bank Pasar Loka");
    expect(institutionMatchesQuery(customName, "pasar")).toBe(true);
    expect(institutionMatchesQuery(customName, "bpl")).toBe(true);
    expect(institutionMatchesQuery(customName, "bca")).toBe(false);
  });
});
