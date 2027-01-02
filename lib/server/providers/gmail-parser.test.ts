import { afterEach, describe, expect, it, vi } from "vitest";

const { generateContent } = vi.hoisted(() => ({
  generateContent: vi.fn(),
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent };
  },
  Type: {
    OBJECT: "OBJECT",
    STRING: "STRING",
    INTEGER: "INTEGER",
    BOOLEAN: "BOOLEAN",
    NUMBER: "NUMBER",
    ARRAY: "ARRAY",
  },
}));

import { jakartaDateOnly } from "../jakarta";
import {
  createGeminiGmailParserProvider,
  validateGmailExtraction,
} from "./gmail-parser";

const ENV_KEYS = ["GEMINI_API_KEY", "GEMINI_MODEL", "GEMINI_MODEL_FALLBACKS"] as const;
const ORIGINAL_ENV: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

const TODAY = jakartaDateOnly();
const VALID_EXTRACTION = {
  isFinancialSlip: true,
  type: "MONEY_OUT",
  amountMinor: 50_000,
  currencyCode: "IDR",
  occurredAt: TODAY,
  category: "food",
  sourceInstitution: "BCA",
  accountLast4: "8821",
  merchant: "Kopi Kenangan",
  confidence: 0.92,
  notes: null,
};

const INPUT = {
  sender: "BCA <bca@bca.co.id>",
  subject: "Bukti Transfer BCA",
  receivedAt: new Date(),
  plainText: "Pembayaran berhasil Rp50.000 ke Kopi Kenangan",
};

function queue(...responses: Array<string | Error | { status: number }>): void {
  let index = 0;
  generateContent.mockImplementation(async () => {
    const outcome = responses[index] ?? responses[responses.length - 1];
    index += 1;
    if (typeof outcome === "string") return { text: outcome };
    if (outcome instanceof Error) throw outcome;
    throw Object.assign(new Error(`HTTP ${outcome.status}`), { status: outcome.status });
  });
}

describe("validateGmailExtraction", () => {
  it("accepts a complete financial slip", () => {
    expect(validateGmailExtraction(VALID_EXTRACTION)).not.toBeNull();
  });

  it("accepts isCashWithdrawal as optional boolean", () => {
    expect(validateGmailExtraction({ ...VALID_EXTRACTION, isCashWithdrawal: true })).toMatchObject({
      isCashWithdrawal: true,
    });
    expect(validateGmailExtraction({ ...VALID_EXTRACTION, isCashWithdrawal: false })).toMatchObject({
      isCashWithdrawal: false,
    });
    expect(validateGmailExtraction({ ...VALID_EXTRACTION, isCashWithdrawal: "yes" })).toBeNull();
  });

  it("accepts a non-slip with minimal fields", () => {
    const result = validateGmailExtraction({ isFinancialSlip: false, confidence: 0.9 });
    expect(result).toMatchObject({ isFinancialSlip: false, confidence: 0.9 });
  });

  it("rejects missing critical fields and invalid categories", () => {
    expect(validateGmailExtraction({ ...VALID_EXTRACTION, amountMinor: null })).toBeNull();
    expect(validateGmailExtraction({ ...VALID_EXTRACTION, occurredAt: null })).toBeNull();
    expect(
      validateGmailExtraction({ ...VALID_EXTRACTION, type: "MONEY_IN", category: "food" }),
    ).toBeNull();
    expect(validateGmailExtraction({ ...VALID_EXTRACTION, amountMinor: 10.123 })).toBeNull();
  });

  it("sanitizes masked or non-4-digit accountLast4 to null without rejecting the slip", () => {
    for (const value of ["**20", "20", "", "2582****20", "   ", "12345"]) {
      expect(
        validateGmailExtraction({ ...VALID_EXTRACTION, accountLast4: value }),
      ).toMatchObject({ accountLast4: null });
    }
    expect(
      validateGmailExtraction({ ...VALID_EXTRACTION, accountLast4: " 8821 " }),
    ).toMatchObject({ accountLast4: "8821" });
  });

  it("rejects future dates on the Jakarta calendar", () => {
    const future = new Date(`${TODAY}T00:00:00+07:00`);
    future.setUTCDate(future.getUTCDate() + 2);
    const futureDate = jakartaDateOnly(future);
    expect(validateGmailExtraction({ ...VALID_EXTRACTION, occurredAt: futureDate })).toBeNull();
  });
});

describe("Gemini Gmail parser provider", () => {
  afterEach(() => {
    generateContent.mockReset();
    for (const key of ENV_KEYS) {
      if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
      else process.env[key] = ORIGINAL_ENV[key];
    }
  });

  it("asks Gemini for isCashWithdrawal and documents cash withdrawal rules", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "gemini-primary";
    process.env.GEMINI_MODEL_FALLBACKS = "gemini-fallback";
    queue(JSON.stringify({ ...VALID_EXTRACTION, isCashWithdrawal: true }));

    const result = await createGeminiGmailParserProvider().parse(INPUT);

    expect(result).toMatchObject({ ok: true, extraction: { isCashWithdrawal: true } });
    const request = generateContent.mock.calls[0]?.[0] as {
      contents: Array<{ parts: Array<{ text?: string }> }>;
      config: { responseSchema: { properties: Record<string, unknown> } };
    };
    expect(request.config.responseSchema.properties).toHaveProperty("isCashWithdrawal");
    const prompt = request.contents[0]?.parts[0]?.text ?? "";
    expect(prompt).toContain("tarik tunai");
    expect(prompt).toContain("isCashWithdrawal");
  });

  it("returns the validated extraction from the primary model", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "gemini-primary";
    process.env.GEMINI_MODEL_FALLBACKS = "gemini-fallback";
    queue(JSON.stringify(VALID_EXTRACTION));

    const result = await createGeminiGmailParserProvider().parse(INPUT);

    expect(result).toMatchObject({
      ok: true,
      model: "gemini-primary",
      extraction: { amountMinor: 50_000, sourceInstitution: "BCA", accountLast4: "8821" },
    });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it("falls back to the next model on HTTP 429 and reports the fallback model", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "gemini-primary";
    process.env.GEMINI_MODEL_FALLBACKS = "gemini-fallback";
    queue({ status: 429 }, JSON.stringify(VALID_EXTRACTION));

    const result = await createGeminiGmailParserProvider().parse(INPUT);

    expect(result).toMatchObject({ ok: true, model: "gemini-fallback" });
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it("ends with GMAIL_PARSE_RATE_LIMITED when every attempt is rate-limited", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "gemini-primary";
    process.env.GEMINI_MODEL_FALLBACKS = "gemini-fallback";
    queue({ status: 429 }, { status: 429 });

    const result = await createGeminiGmailParserProvider().parse(INPUT);

    expect(result).toEqual({ ok: false, errorCode: "GMAIL_PARSE_RATE_LIMITED" });
  });

  it("never falls back on HTTP 400 and stays fail-closed", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "gemini-primary";
    process.env.GEMINI_MODEL_FALLBACKS = "gemini-fallback";
    queue({ status: 400 });

    const result = await createGeminiGmailParserProvider().parse(INPUT);

    expect(result).toEqual({ ok: false, errorCode: "GMAIL_PARSE_UNAVAILABLE" });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it("fails closed with INVALID_OUTPUT when Gemini returns invalid JSON or invalid schema", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "gemini-primary";
    process.env.GEMINI_MODEL_FALLBACKS = "gemini-fallback";
    queue("not-json");
    expect(await createGeminiGmailParserProvider().parse(INPUT)).toEqual({
      ok: false,
      errorCode: "GMAIL_PARSE_INVALID_OUTPUT",
    });

    queue(JSON.stringify({ ...VALID_EXTRACTION, amountMinor: null }));
    expect(await createGeminiGmailParserProvider().parse(INPUT)).toEqual({
      ok: false,
      errorCode: "GMAIL_PARSE_INVALID_OUTPUT",
    });
  });

  it("stays fail-closed without GEMINI_API_KEY and makes zero calls", async () => {
    delete process.env.GEMINI_API_KEY;
    process.env.GEMINI_MODEL = "gemini-primary";
    process.env.GEMINI_MODEL_FALLBACKS = "gemini-fallback";
    queue(JSON.stringify(VALID_EXTRACTION));

    const result = await createGeminiGmailParserProvider().parse(INPUT);

    expect(result).toEqual({ ok: false, errorCode: "GMAIL_PARSE_UNAVAILABLE" });
    expect(generateContent).not.toHaveBeenCalled();
  });
});
