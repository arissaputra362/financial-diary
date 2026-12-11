import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { jsPDF } from "jspdf";
import { strToU8, zipSync } from "fflate";
import { IdempotencyService } from "./idempotency";
import { ImportService } from "./imports";
import type { WalletActor, WalletRecord } from "../repositories/ledger";
import type { LedgerTransaction } from "./types";
import {
  createFakeImportStorage,
  createFakeLedger,
  createFakeStore,
  type FakeStore,
} from "../testing/fakes";

const HOUSEHOLD_A = "11111111-1111-4111-8111-111111111111";
const HOUSEHOLD_B = "22222222-2222-4222-8222-222222222222";
const USER_A = "33333333-3333-4333-8333-333333333333";
const USER_A2 = "44444444-4444-4444-8444-444444444444";
const USER_B = "55555555-5555-4555-8555-555555555555";
const WALLET_SHARED_A = "66666666-6666-4666-8666-666666666666";
const WALLET_SHARED_A2 = "77777777-7777-4777-8777-777777777777";
const WALLET_PERSONAL_A2 = "88888888-8888-4888-8888-888888888888";
const WALLET_ARCHIVED_A = "99999999-9999-4999-8999-999999999999";
const WALLET_B = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const actorA: WalletActor = { userId: USER_A, householdId: HOUSEHOLD_A, role: "OWNER" };
const actorA2: WalletActor = { userId: USER_A2, householdId: HOUSEHOLD_A, role: "MEMBER" };
const actorB: WalletActor = { userId: USER_B, householdId: HOUSEHOLD_B, role: "OWNER" };

function makeWallet(overrides: Partial<WalletRecord> & { id: string; householdId: string; createdByUserId: string }): WalletRecord {
  return {
    createdByDisplayName: "Pengguna",
    scope: "SHARING",
    name: "Dompet Utama",
    purpose: null,
    openingBalanceMinor: 0,
    officialInstitutionId: null,
    customInstitutionId: null,
    institution: null,
    archivedAt: null,
    archivedByUserId: null,
    systemKey: null,
    createdAt: new Date("2026-10-01T00:00:00.000Z"),
    updatedAt: new Date("2026-10-01T00:00:00.000Z"),
    ...overrides,
  };
}

function createTransactionalFake(store: FakeStore) {
  const base = createFakeLedger(store);
  const transaction: LedgerTransaction = async (fn) => {
    const txSnap = structuredClone(store.transactions);
    const batchSnap = structuredClone(store.importBatches);
    const rowSnap = structuredClone(store.importRows);
    const idemSnap = new Map(
      [...store.idempotency.entries()].map(([k, v]) => [k, structuredClone(v)]),
    );
    try {
      return await fn(base.repos);
    } catch (error) {
      store.transactions.splice(0, store.transactions.length, ...txSnap);
      store.importBatches.splice(0, store.importBatches.length, ...batchSnap);
      store.importRows.splice(0, store.importRows.length, ...rowSnap);
      store.idempotency.clear();
      for (const [k, v] of idemSnap) store.idempotency.set(k, v);
      throw error;
    }
  };
  return { repos: base.repos, transaction };
}

function setup() {
  const store = createFakeStore();
  store.wallets.push(
    makeWallet({ id: WALLET_SHARED_A, householdId: HOUSEHOLD_A, createdByUserId: USER_A, name: "Dompet Keluarga" }),
    makeWallet({ id: WALLET_SHARED_A2, householdId: HOUSEHOLD_A, createdByUserId: USER_A, name: "Tabungan Bersama" }),
    makeWallet({
      id: WALLET_PERSONAL_A2,
      householdId: HOUSEHOLD_A,
      createdByUserId: USER_A2,
      scope: "PERSONAL",
      name: "Dompet Rahasia A2",
    }),
    makeWallet({
      id: WALLET_ARCHIVED_A,
      householdId: HOUSEHOLD_A,
      createdByUserId: USER_A,
      name: "Dompet Arsip",
      archivedAt: new Date("2026-11-01T00:00:00.000Z"),
    }),
    makeWallet({ id: WALLET_B, householdId: HOUSEHOLD_B, createdByUserId: USER_B, name: "Dompet B" }),
  );
  const { repos, transaction } = createTransactionalFake(store);
  const storage = createFakeImportStorage();
  const idempotency = new IdempotencyService(transaction);
  const service = new ImportService(repos, transaction, idempotency, storage.storage);
  return { store, repos, service, storage };
}

function csvFile(csvText: string, fileName = "mutasi.csv") {
  const bytes = new TextEncoder().encode(csvText);
  return {
    bytes,
    fileName,
    mimeType: "text/csv",
    sizeBytes: bytes.byteLength,
  };
}

function buildSimpleXlsx(rows: string[][]): Uint8Array {
  const sharedStrings: string[] = [];
  const stringIndex = new Map<string, number>();
  const idxFor = (text: string) => {
    const existing = stringIndex.get(text);
    if (existing !== undefined) return existing;
    const idx = sharedStrings.length;
    sharedStrings.push(text);
    stringIndex.set(text, idx);
    return idx;
  };
  const sheetRows = rows
    .map((cells, rIdx) => {
      const cellsXml = cells
        .map((val, cIdx) => {
          const col = String.fromCharCode(65 + cIdx);
          return `<c r="${col}${rIdx + 1}" t="s"><v>${idxFor(val)}</v></c>`;
        })
        .join("");
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    })
    .join("");
  const sstXml = `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">${sharedStrings.map((s) => `<si><t>${s}</t></si>`).join("")}</sst>`;
  const sheetXml = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`;
  const wbXml = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Mutasi" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const relsXml = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`;

  return zipSync({
    "[Content_Types].xml": strToU8(contentTypes),
    "_rels/.rels": strToU8(rootRels),
    "xl/workbook.xml": strToU8(wbXml),
    "xl/_rels/workbook.xml.rels": strToU8(relsXml),
    "xl/worksheets/sheet1.xml": strToU8(sheetXml),
    "xl/sharedStrings.xml": strToU8(sstXml),
  });
}

function buildSamplePdf(lines: string[]): Uint8Array {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  doc.setFontSize(10);
  let y = 40;
  for (const line of lines) {
    doc.text(line, 40, y);
    y += 16;
  }
  return new Uint8Array(doc.output("arraybuffer"));
}

describe("ImportService", () => {
  it("parses CSV into draft rows without writing any ledger transactions and neutralizes formula snippets", async () => {
    const { service, store } = setup();
    const csv = [
      "Tanggal,Keterangan,Debit,Kredit,Status",
      "2026-11-01,=HYPERLINK(\"http://bad\") Warung Kopi,25000,,SETTLED",
      "2026-11-02,Gaji Proyek,,1500000,PENDING",
    ].join("\n");

    const res = await service.uploadAndParse(
      actorA,
      { file: csvFile(csv), walletId: WALLET_SHARED_A },
      "idem-upload-1",
    );

    expect(res.status).toBe(201);
    expect(store.transactions).toHaveLength(0);
    expect(store.importBatches).toHaveLength(1);
    expect(store.importRows).toHaveLength(2);

    const body = res.body as {
      batch: { id: string; sourceFormat: string; counts: { total: number; ready: number; needsReview: number } };
      rows: Array<{ reviewStatus: string; included: boolean; rawSnippet: string; merchant: string | null }>;
    };
    expect(body.batch.sourceFormat).toBe("CSV");
    expect(body.batch.counts).toMatchObject({ total: 2, ready: 1, needsReview: 1 });
    expect(body.rows[0]!.reviewStatus).toBe("READY");
    expect(body.rows[0]!.included).toBe(true);
    expect(body.rows[0]!.rawSnippet.startsWith("'") || !body.rows[0]!.rawSnippet.startsWith("=")).toBe(true);
    expect(body.rows[0]!.merchant?.startsWith("'=")).toBe(true);
    expect(body.rows[1]!.reviewStatus).toBe("NEEDS_REVIEW");
    expect(body.rows[1]!.included).toBe(false);
  });

  it("maps PDF sourceFormat to PDF_TEXT and parses XLSX cleanly", async () => {
    const { service } = setup();
    const xlsxBytes = buildSimpleXlsx([
      ["Tanggal", "Keterangan", "Debit", "Kredit"],
      ["2026-11-05", "Belanja Sayur", "45000", ""],
    ]);
    const xlsxRes = await service.uploadAndParse(
      actorA,
      {
        file: {
          bytes: xlsxBytes,
          fileName: "mutasi.xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          sizeBytes: xlsxBytes.byteLength,
        },
        walletId: WALLET_SHARED_A,
      },
      "idem-xlsx-1",
    );
    expect(xlsxRes.status).toBe(201);
    expect((xlsxRes.body as { batch: { sourceFormat: string } }).batch.sourceFormat).toBe("XLSX");

    const pdfBytes = buildSamplePdf([
      "PERIODE: NOVEMBER 2026",
      "01/11 SALDO AWAL 500,000.00",
      "03/11 WARUNG MAKAN 35,000.00 DB",
      "MUTASI DB : 1 35,000.00",
      "SALDO AKHIR 465,000.00",
    ]);
    const pdfRes = await service.uploadAndParse(
      actorA,
      {
        file: {
          bytes: pdfBytes,
          fileName: "estatement.pdf",
          mimeType: "application/pdf",
          sizeBytes: pdfBytes.byteLength,
        },
        walletId: WALLET_SHARED_A,
        pdfPassword: "rahasia-pdf-jangan-disimpan",
      },
      "idem-pdf-1",
    );
    expect(pdfRes.status).toBe(201);
    const pdfBody = pdfRes.body as {
      batch: {
        sourceFormat: string;
        checksumSummary: {
          available: boolean;
          matched: boolean;
          skippedOpeningBalanceRows: number;
        };
      };
    };
    expect(pdfBody.batch.sourceFormat).toBe("PDF_TEXT");
    expect(pdfBody.batch.checksumSummary.available).toBe(true);
    expect(pdfBody.batch.checksumSummary.matched).toBe(true);
    expect(pdfBody.batch.checksumSummary.skippedOpeningBalanceRows).toBe(1);

    const serializedResponse = JSON.stringify(pdfBody);
    expect(serializedResponse).not.toContain("rahasia-pdf-jangan-disimpan");
  });

  it("compensates private storage when DB batch creation fails", async () => {
    const { repos, service, storage } = setup();
    const originalCreate = repos.imports.createBatchWithRows.bind(repos.imports);
    repos.imports.createBatchWithRows = async () => {
      throw new Error("Simulated DB failure");
    };

    const csv = "Tanggal,Keterangan,Debit\n2026-11-01,Kopi,15000";
    await expect(
      service.uploadAndParse(actorA, { file: csvFile(csv), walletId: WALLET_SHARED_A }, "idem-fail-db"),
    ).rejects.toThrow("Simulated DB failure");

    expect(storage.put).toHaveBeenCalledTimes(1);
    expect(storage.del).toHaveBeenCalledTimes(1);
    expect(storage.files.size).toBe(0);
    repos.imports.createBatchWithRows = originalCreate;
  });

  it("returns 409 DUPLICATE_IMPORT per household, redacts private wallet metadata for other members, and isolates across households", async () => {
    const { service } = setup();
    const csv = "Tanggal,Keterangan,Debit\n2026-11-01,Makan Siang,20000";

    const first = await service.uploadAndParse(
      actorA2,
      { file: csvFile(csv), walletId: WALLET_PERSONAL_A2 },
      "idem-dup-a2",
    );
    expect(first.status).toBe(201);

    const dupVisible = await service.uploadAndParse(
      actorA2,
      { file: csvFile(csv), walletId: WALLET_PERSONAL_A2 },
      "idem-dup-a2-retry",
    );
    expect(dupVisible.status).toBe(409);
    expect(dupVisible.body).toMatchObject({
      error: {
        code: "DUPLICATE_IMPORT",
        existingBatch: {
          wallet: { id: WALLET_PERSONAL_A2, name: "Dompet Rahasia A2", scope: "PERSONAL" },
        },
      },
    });

    const dupRedacted = await service.uploadAndParse(
      actorA,
      { file: csvFile(csv), walletId: WALLET_SHARED_A },
      "idem-dup-a1",
    );
    expect(dupRedacted.status).toBe(409);
    const serialized = JSON.stringify(dupRedacted.body);
    expect(dupRedacted.body).toMatchObject({ error: { code: "DUPLICATE_IMPORT" } });
    expect(serialized).not.toContain("existingBatch");
    expect(serialized).not.toContain("Dompet Rahasia A2");
    expect(serialized).not.toContain(WALLET_PERSONAL_A2);

    const otherHousehold = await service.uploadAndParse(
      actorB,
      { file: csvFile(csv), walletId: WALLET_B },
      "idem-dup-b",
    );
    expect(otherHousehold.status).toBe(201);
  });

  it("enforces household/wallet 404 isolation and 410 IMPORT_EXPIRED on getBatch", async () => {
    const { service, store } = setup();
    const csv = "Tanggal,Keterangan,Debit\n2026-11-01,Kopi,15000";
    const uploaded = await service.uploadAndParse(
      actorA2,
      { file: csvFile(csv), walletId: WALLET_PERSONAL_A2 },
      "idem-iso-1",
    );
    const batchId = (uploaded.body as { batch: { id: string } }).batch.id;

    await expect(service.getBatch(actorA, batchId, { limit: 50 })).rejects.toMatchObject({
      statusCode: 404,
      code: "NOT_FOUND",
    });
    await expect(service.getBatch(actorB, batchId, { limit: 50 })).rejects.toMatchObject({
      statusCode: 404,
      code: "NOT_FOUND",
    });
    await expect(service.getBatch(actorA2, "bukan-uuid", { limit: 50 })).rejects.toMatchObject({
      statusCode: 404,
      code: "NOT_FOUND",
    });

    store.importBatches[0]!.expiresAt = new Date(Date.now() - 1000);
    await expect(service.getBatch(actorA2, batchId, { limit: 50 })).rejects.toMatchObject({
      statusCode: 410,
      code: "IMPORT_EXPIRED",
    });
  });

  it("rejects undo for a confirmed batch after its review window expires", async () => {
    const { service, store } = setup();
    const uploaded = await service.uploadAndParse(
      actorA,
      { file: csvFile("Tanggal,Keterangan,Debit\n2026-11-01,Kopi,15000"), walletId: WALLET_SHARED_A },
      "idem-expired-undo-upload",
    );
    const { batch, rows } = uploaded.body as {
      batch: { id: string };
      rows: Array<{ id: string }>;
    };
    await service.confirmBatch(actorA, batch.id, { rowIds: [rows[0]!.id] }, "idem-expired-undo-confirm");
    store.importBatches[0]!.expiresAt = new Date(Date.now() - 1000);

    await expect(service.undoBatch(actorA, batch.id, "idem-expired-undo")).rejects.toMatchObject({
      statusCode: 410,
      code: "IMPORT_EXPIRED",
    });
    expect(store.importBatches[0]!.status).toBe("CONFIRMED");
    expect(store.transactions[0]!.deletedAt).toBeNull();
  });

  it("re-evaluates duplicate candidates when patching batch wallet", async () => {
    const { service, store, repos } = setup();
    const querySpy = vi.spyOn(repos.imports, "findActiveTransactionsForDuplicateCheck");
    store.transactions.push({
      id: randomUUID(),
      householdId: HOUSEHOLD_A,
      createdByUserId: USER_A,
      type: "MONEY_OUT",
      amountMinor: 50_000,
      currencyCode: "IDR",
      category: "food",
      merchant: "Resto B",
      note: null,
      occurredAt: new Date("2026-11-03T05:00:00.000Z"),
      source: "MANUAL",
      receiptId: null,
      transferGroupId: null,
      importBatchId: null,
      walletId: WALLET_SHARED_A2,
      deletedAt: null,
      deletedByUserId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const csv = "Tanggal,Keterangan,Debit\n2026-11-03,Resto B,50000";
    const upload = await service.uploadAndParse(
      actorA,
      { file: csvFile(csv), walletId: WALLET_SHARED_A },
      "idem-wpatch-upload",
    );
    const batchId = (upload.body as { batch: { id: string } }).batch.id;
    expect((upload.body as { rows: Array<{ reviewStatus: string }> }).rows[0]!.reviewStatus).toBe("READY");

    const patched = await service.updateBatchWallet(
      actorA,
      batchId,
      { walletId: WALLET_SHARED_A2 },
      "idem-wpatch-1",
    );
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({
      batch: { wallet: { id: WALLET_SHARED_A2 }, counts: { duplicates: 1, ready: 0 } },
      updatedCandidates: { duplicateCandidates: 1 },
    });
    expect(querySpy).toHaveBeenLastCalledWith(
      HOUSEHOLD_A,
      WALLET_SHARED_A2,
      {
        min: new Date("2026-11-01T05:00:00.000Z"),
        max: new Date("2026-11-05T05:00:00.000Z"),
      },
    );

    await expect(
      service.updateBatchWallet(actorA, batchId, { walletId: WALLET_ARCHIVED_A }, "idem-wpatch-arch"),
    ).rejects.toMatchObject({ statusCode: 422, code: "WALLET_UNAVAILABLE" });
  });

  it("persists category edits and keeps income-transfer-income changes valid", async () => {
    const { service } = setup();
    const uploaded = await service.uploadAndParse(
      actorA,
      {
        file: csvFile(
          "Tanggal,Keterangan,Debit,Kredit,Status\n2026-11-04,Bonus Proyek,,90000,SETTLED",
        ),
        walletId: WALLET_SHARED_A,
      },
      "idem-category-type-flow-upload",
    );
    const { batch, rows } = uploaded.body as {
      batch: { id: string };
      rows: Array<{ id: string }>;
    };
    const rowId = rows[0]!.id;

    const categoryEdit = await service.updateRow(
      actorA,
      batch.id,
      rowId,
      { category: "gift_donation" },
      "idem-category-type-flow-category",
    );
    expect(categoryEdit.body).toMatchObject({
      row: { type: "MONEY_IN", category: "gift_donation", reviewStatus: "READY", included: true },
    });

    const reloaded = await service.getBatch(actorA, batch.id, { limit: 50 });
    expect(reloaded.body).toMatchObject({
      rows: [{ id: rowId, category: "gift_donation", reviewStatus: "READY", included: true }],
    });

    const switchToTransfer = await service.updateRow(
      actorA,
      batch.id,
      rowId,
      { type: "TRANSFER", category: null },
      "idem-category-type-flow-transfer",
    );
    expect(switchToTransfer.body).toMatchObject({
      row: { type: "TRANSFER", category: null, targetWalletId: null, reviewStatus: "INVALID", included: false },
    });

    const selectTransferWallet = await service.updateRow(
      actorA,
      batch.id,
      rowId,
      { targetWalletId: WALLET_SHARED_A2 },
      "idem-category-type-flow-target",
    );
    expect(selectTransferWallet.body).toMatchObject({
      row: { type: "TRANSFER", category: null, targetWalletId: WALLET_SHARED_A2, reviewStatus: "NEEDS_REVIEW", included: false },
    });

    const includeTransfer = await service.updateRow(
      actorA,
      batch.id,
      rowId,
      { included: true },
      "idem-category-type-flow-include-transfer",
    );
    expect(includeTransfer.body).toMatchObject({
      row: { type: "TRANSFER", category: null, targetWalletId: WALLET_SHARED_A2, reviewStatus: "READY", included: true },
    });

    const switchBackToIncome = await service.updateRow(
      actorA,
      batch.id,
      rowId,
      { type: "MONEY_IN", category: "income", targetWalletId: null },
      "idem-category-type-flow-income",
    );
    expect(switchBackToIncome.body).toMatchObject({
      row: { type: "MONEY_IN", category: "income", targetWalletId: null, reviewStatus: "READY", included: true },
    });
  });

  it("validates row updates and confirms single & two-leg transfer transactions atomically, then supports atomic undo", async () => {
    const { service, store } = setup();
    const csv = [
      "Tanggal,Keterangan,Debit,Kredit,Status",
      "2026-11-01,Kopi Susu,25000,,SETTLED",
      "2026-11-02,Topup Tabungan,100000,,SETTLED",
      "2026-11-03,Bonus Proyek,,500000,PENDING",
    ].join("\n");

    const upload = await service.uploadAndParse(
      actorA,
      { file: csvFile(csv), walletId: WALLET_SHARED_A },
      "idem-flow-upload",
    );
    const { batch, rows } = upload.body as {
      batch: { id: string };
      rows: Array<{ id: string; reviewStatus: string; included: boolean }>;
    };

    /* Row 2 switched to TRANSFER: same-wallet rejected, archived rejected, valid target succeeds. */
    await expect(
      service.updateRow(
        actorA,
        batch.id,
        rows[1]!.id,
        { type: "TRANSFER", targetWalletId: WALLET_SHARED_A },
        "idem-row-same",
      ),
    ).rejects.toMatchObject({ statusCode: 422, code: "TRANSFER_WALLET_INVALID" });

    await expect(
      service.updateRow(
        actorA,
        batch.id,
        rows[1]!.id,
        { type: "TRANSFER", targetWalletId: WALLET_ARCHIVED_A },
        "idem-row-arch",
      ),
    ).rejects.toMatchObject({ statusCode: 422, code: "WALLET_UNAVAILABLE" });

    const transferEdit = await service.updateRow(
      actorA,
      batch.id,
      rows[1]!.id,
      { type: "TRANSFER", targetWalletId: WALLET_SHARED_A2, included: true },
      "idem-row-trf-ok",
    );
    expect(transferEdit.status).toBe(200);
    expect(transferEdit.body).toMatchObject({
      row: { type: "TRANSFER", category: null, targetWalletId: WALLET_SHARED_A2, included: true },
    });

    /* Non-settled row stays NEEDS_REVIEW even when client passes reviewStatus: READY + included: true. */
    const nonSettledEdit = await service.updateRow(
      actorA,
      batch.id,
      rows[2]!.id,
      { included: true, reviewStatus: "READY" },
      "idem-row-ns",
    );
    expect(nonSettledEdit.body).toMatchObject({
      row: { reviewStatus: "NEEDS_REVIEW", included: true },
    });

    /* Confirm all 3 rows atomically. */
    const rowIds = rows.map((r) => r.id);
    const confirm = await service.confirmBatch(
      actorA,
      batch.id,
      { rowIds },
      "idem-confirm-1",
    );
    expect(confirm.status).toBe(201);
    const confirmBody = confirm.body as {
      batch: { status: string; counts: { saved: number } };
      savedRowIds: string[];
      transactions: Array<{ rowId: string; transactionId: string; type: string; walletId: string; transferGroupId: string | null }>;
    };
    expect(confirmBody.batch.status).toBe("CONFIRMED");
    expect(confirmBody.batch.counts.saved).toBe(3);
    expect(confirmBody.savedRowIds).toHaveLength(3);
    /* Row 1 = 1 tx, Row 2 (TRANSFER) = 2 legs, Row 3 = 1 tx => 4 ledger rows. */
    expect(confirmBody.transactions).toHaveLength(4);
    expect(store.transactions).toHaveLength(4);
    expect(store.transactions.every((tx) => tx.source === "IMPORT" && tx.importBatchId === batch.id)).toBe(true);

    const transferLegs = store.transactions.filter((tx) => tx.transferGroupId !== null);
    expect(transferLegs).toHaveLength(2);
    expect(transferLegs[0]!.transferGroupId).toBe(transferLegs[1]!.transferGroupId);

    /* Idempotency replay returns identical 201 and does not duplicate ledger rows. */
    const replay = await service.confirmBatch(actorA, batch.id, { rowIds }, "idem-confirm-1");
    expect(replay.status).toBe(201);
    expect(replay.body).toEqual(confirm.body);
    expect(store.transactions).toHaveLength(4);

    /* Different payload on same Idempotency-Key -> 409 IDEMPOTENCY_CONFLICT. */
    await expect(
      service.confirmBatch(actorA, batch.id, { rowIds: [rows[0]!.id] }, "idem-confirm-1"),
    ).rejects.toMatchObject({ statusCode: 409, code: "IDEMPOTENCY_CONFLICT" });

    /* Undo soft-deletes all 4 transactions (including both transfer legs) and restores row statuses. */
    const undo = await service.undoBatch(actorA, batch.id, "idem-undo-1");
    expect(undo.status).toBe(200);
    expect(undo.body).toMatchObject({
      batch: { status: "REVIEW" },
      restoredRows: 3,
      softDeletedTransactions: 4,
    });
    expect(store.transactions.every((tx) => tx.deletedAt !== null)).toBe(true);

    const row3AfterUndo = store.importRows.find((r) => r.id === rows[2]!.id)!;
    expect(row3AfterUndo.reviewStatus).toBe("NEEDS_REVIEW");
    expect(row3AfterUndo.transactionId).toBeNull();
    expect(row3AfterUndo.included).toBe(true);

    /* New undo request on already-undone REVIEW batch -> idempotent 200 no-op. */
    const secondUndo = await service.undoBatch(actorA, batch.id, "idem-undo-2");
    expect(secondUndo.status).toBe(200);
    expect(secondUndo.body).toMatchObject({ restoredRows: 0, softDeletedTransactions: 0 });
  });

  it("rolls back entire confirm batch if any row fails validation", async () => {
    const { service, store } = setup();
    const csv = [
      "Tanggal,Keterangan,Debit",
      "2026-11-01,Kopi,20000",
      "2026-11-02,Parkir,10000",
    ].join("\n");

    const upload = await service.uploadAndParse(
      actorA,
      { file: csvFile(csv), walletId: WALLET_SHARED_A },
      "idem-rollback-upload",
    );
    const { batch, rows } = upload.body as {
      batch: { id: string };
      rows: Array<{ id: string }>;
    };

    /* Force second row invalid by omitting inclusion. */
    await service.updateRow(actorA, batch.id, rows[1]!.id, { included: false }, "idem-rb-skip");

    await expect(
      service.confirmBatch(
        actorA,
        batch.id,
        { rowIds: [rows[0]!.id, rows[1]!.id] },
        "idem-rb-confirm",
      ),
    ).rejects.toMatchObject({ statusCode: 422, code: "VALIDATION_ERROR" });

    expect(store.transactions).toHaveLength(0);
    expect(store.importBatches[0]!.status).toBe("REVIEW");
    expect(store.importRows.every((row) => row.reviewStatus !== "SAVED")).toBe(true);
  });

  it("rejects confirm on un-decided duplicate candidate with 422 DUPLICATE_REQUIRES_DECISION", async () => {
    const { service, store } = setup();
    store.transactions.push({
      id: randomUUID(),
      householdId: HOUSEHOLD_A,
      createdByUserId: USER_A,
      type: "MONEY_OUT",
      amountMinor: 30_000,
      currencyCode: "IDR",
      category: "food",
      merchant: "Bakso",
      note: null,
      occurredAt: new Date("2026-11-01T05:00:00.000Z"),
      source: "MANUAL",
      receiptId: null,
      transferGroupId: null,
      importBatchId: null,
      walletId: WALLET_SHARED_A,
      deletedAt: null,
      deletedByUserId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const csv = "Tanggal,Keterangan,Debit\n2026-11-01,Bakso,30000";
    const upload = await service.uploadAndParse(
      actorA,
      { file: csvFile(csv), walletId: WALLET_SHARED_A },
      "idem-dup-decision",
    );
    const { batch, rows } = upload.body as { batch: { id: string }; rows: Array<{ id: string }> };

    await expect(
      service.confirmBatch(actorA, batch.id, { rowIds: [rows[0]!.id] }, "idem-dup-confirm"),
    ).rejects.toMatchObject({ statusCode: 422, code: "DUPLICATE_REQUIRES_DECISION" });
  });

  it("never exposes pdfPassword in idempotency records, DB rows, or error responses", async () => {
    const { service, store } = setup();
    const secretPassword = "SuperSecretPdfPassword123";
    const encryptedFakePdf = Buffer.from("%PDF-1.7\n1 0 obj<</Encrypt 2 0 R>>endobj");

    await expect(
      service.uploadAndParse(
        actorA,
        {
          file: {
            bytes: encryptedFakePdf,
            fileName: "locked.pdf",
            mimeType: "application/pdf",
            sizeBytes: encryptedFakePdf.byteLength,
          },
          walletId: WALLET_SHARED_A,
          pdfPassword: secretPassword,
        },
        "idem-pw-test",
      ),
    ).rejects.toThrow();

    const storeText = JSON.stringify({
      batches: store.importBatches,
      rows: store.importRows,
      idem: [...store.idempotency.entries()],
    });
    expect(storeText).not.toContain(secretPassword);
  });
});
