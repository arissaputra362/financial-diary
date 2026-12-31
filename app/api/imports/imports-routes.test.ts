import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { authenticatedRequest, type AuthenticatedContext } from "@/lib/server/auth";
import { forbidden, unauthorized } from "@/lib/server/errors";
import { IdempotencyService } from "@/lib/server/services/idempotency";
import { ImportService } from "@/lib/server/services/imports";
import { TransactionService } from "@/lib/server/services/transaction";
import {
  createFakeImportStorage,
  createFakeLedger,
  createFakeStore,
} from "@/lib/server/testing/fakes";
import { POST as importsPost } from "./route";
import { GET as batchGet, PATCH as batchPatch } from "./[batchId]/route";
import { PATCH as rowPatch } from "./[batchId]/rows/[rowId]/route";
import { POST as confirmPost } from "./[batchId]/confirm/route";
import { POST as undoPost } from "./[batchId]/undo/route";
import { GET as transactionsGet } from "../transactions/route";

vi.mock("@/lib/server/auth", () => ({
  createServices: vi.fn(),
  authenticatedRequest: vi.fn(),
}));

const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const USER = "33333333-3333-4333-8333-333333333333";
const WALLET_A = "66666666-6666-4666-8666-666666666666";
const WALLET_B = "77777777-7777-4777-8777-777777777777";

function buildHarness() {
  const store = createFakeStore();
  store.wallets.push(
    {
      id: WALLET_A,
      householdId: HOUSEHOLD,
      createdByUserId: USER,
      createdByDisplayName: "Ana",
      scope: "SHARING",
      name: "Dompet Keluarga",
      purpose: null,
      openingBalanceMinor: 0,
      officialInstitutionId: null,
      customInstitutionId: null,
      institution: null,
      archivedAt: null,
      archivedByUserId: null,
      systemKey: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: WALLET_B,
      householdId: HOUSEHOLD,
      createdByUserId: USER,
      createdByDisplayName: "Ana",
      scope: "SHARING",
      name: "Tabungan Bersama",
      purpose: null,
      openingBalanceMinor: 0,
      officialInstitutionId: null,
      customInstitutionId: null,
      institution: null,
      archivedAt: null,
      archivedByUserId: null,
      systemKey: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  );
  const { repos, transaction } = createFakeLedger(store);
  const idempotency = new IdempotencyService(transaction);
  const storage = createFakeImportStorage();
  const context: AuthenticatedContext = {
    state: {
      user: { id: USER, email: "ana@example.com", displayName: "Ana" },
      household: { id: HOUSEHOLD, name: "Keluarga Ana" },
      role: "OWNER",
      status: "APPROVED",
      nextAction: "OPEN_HOME",
    },
    userId: USER,
    householdId: HOUSEHOLD,
    role: "OWNER",
    sessionId: "sid-imports",
    auth: {} as AuthenticatedContext["auth"],
    family: {} as AuthenticatedContext["family"],
    transactions: new TransactionService(repos, transaction, idempotency),
    wallets: {} as AuthenticatedContext["wallets"],
    institutions: {} as AuthenticatedContext["institutions"],
    imports: new ImportService(repos, transaction, idempotency, storage.storage),
    ocr: {} as AuthenticatedContext["ocr"],
    dashboard: {} as AuthenticatedContext["dashboard"],
    reports: {} as AuthenticatedContext["reports"],
    budget: {} as AuthenticatedContext["budget"],
    goals: {} as AuthenticatedContext["goals"],
    advisor: {} as AuthenticatedContext["advisor"],
    notifications: {} as AuthenticatedContext["notifications"],
    gmailIntegration: {} as AuthenticatedContext["gmailIntegration"],
    gmailSync: {} as AuthenticatedContext["gmailSync"],
    templates: {} as AuthenticatedContext["templates"],
    bills: {} as AuthenticatedContext["bills"],
    adjustments: {} as AuthenticatedContext["adjustments"],
  };
  return { context, store };
}

function uploadFormRequest(
  csvText: string,
  walletId = WALLET_A,
  idempotencyKey = "idem-route-key-1",
  fileName = "mutasi.csv",
) {
  const form = new FormData();
  form.set("file", new File([csvText], fileName, { type: "text/csv" }));
  form.set("walletId", walletId);
  return new Request("http://localhost/api/imports", {
    method: "POST",
    headers: { "idempotency-key": idempotencyKey },
    body: form,
  });
}

function jsonRequest(
  url: string,
  method: "PATCH" | "POST",
  body: unknown,
  idempotencyKey?: string,
) {
  return new Request(url, {
    method,
    headers: {
      "content-type": "application/json",
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
    },
    body: JSON.stringify(body),
  });
}

beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret-please-change";
});

describe("/api/imports routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("enforces auth, approved membership, and Idempotency-Key requirement", async () => {
    vi.mocked(authenticatedRequest).mockRejectedValueOnce(unauthorized());
    const unauth = await importsPost(uploadFormRequest("Tanggal,Keterangan,Debit\n2026-11-01,Kopi,10000"));
    expect(unauth.status).toBe(401);
    await expect(unauth.json()).resolves.toMatchObject({ error: { code: "UNAUTHORIZED" } });

    vi.mocked(authenticatedRequest).mockRejectedValueOnce(forbidden("ACCESS_PENDING", "Menunggu persetujuan."));
    const pending = await importsPost(uploadFormRequest("Tanggal,Keterangan,Debit\n2026-11-01,Kopi,10000"));
    expect(pending.status).toBe(403);

    const harness = buildHarness();
    vi.mocked(authenticatedRequest).mockResolvedValue(harness.context);
    const missingKey = await importsPost(
      new Request("http://localhost/api/imports", { method: "POST", body: new FormData() }),
    );
    expect(missingKey.status).toBe(400);
    await expect(missingKey.json()).resolves.toMatchObject({
      error: { code: "INVALID_IDEMPOTENCY_KEY" },
    });
  });

  it("drives all 6 endpoints end-to-end and filters GET /api/transactions?source=IMPORT", async () => {
    const harness = buildHarness();
    vi.mocked(authenticatedRequest).mockResolvedValue(harness.context);

    const csv = [
      "Tanggal,Keterangan,Debit",
      "2026-11-01,Kopi Pagi,18000",
      "2026-11-02,Makan Siang,32000",
    ].join("\n");

    const postRes = await importsPost(uploadFormRequest(csv, WALLET_A, "idem-e2e-upload"));
    expect(postRes.status).toBe(201);
    expect(postRes.headers.get("set-cookie")).toBeTruthy();
    const uploaded = await postRes.json();
    const batchId = uploaded.batch.id as string;
    const row1Id = uploaded.rows[0].id as string;
    const row2Id = uploaded.rows[1].id as string;

    /* GET /api/imports/[batchId] */
    const getRes = await batchGet(
      new Request(`http://localhost/api/imports/${batchId}?limit=1`),
      { params: Promise.resolve({ batchId }) },
    );
    expect(getRes.status).toBe(200);
    const page1 = await getRes.json();
    expect(page1.rows).toHaveLength(1);
    expect(page1.nextCursor).toBe("1");

    const getPage2 = await batchGet(
      new Request(`http://localhost/api/imports/${batchId}?cursor=1&limit=10`),
      { params: Promise.resolve({ batchId }) },
    );
    expect(getPage2.status).toBe(200);
    const page2 = await getPage2.json();
    expect(page2.rows).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();

    /* PATCH /api/imports/[batchId] */
    const patchBatchRes = await batchPatch(
      jsonRequest(
        `http://localhost/api/imports/${batchId}`,
        "PATCH",
        { walletId: WALLET_B },
        "idem-e2e-patch-batch",
      ),
      { params: Promise.resolve({ batchId }) },
    );
    expect(patchBatchRes.status).toBe(200);
    await expect(patchBatchRes.json()).resolves.toMatchObject({
      batch: { wallet: { id: WALLET_B } },
    });

    /* PATCH /api/imports/[batchId]/rows/[rowId] */
    const patchRowRes = await rowPatch(
      jsonRequest(
        `http://localhost/api/imports/${batchId}/rows/${row1Id}`,
        "PATCH",
        { merchant: "Kopi Pilihan", category: "food" },
        "idem-e2e-patch-row",
      ),
      { params: Promise.resolve({ batchId, rowId: row1Id }) },
    );
    expect(patchRowRes.status).toBe(200);
    await expect(patchRowRes.json()).resolves.toMatchObject({
      row: { merchant: "Kopi Pilihan", category: "food" },
    });

    /* POST /api/imports/[batchId]/confirm */
    const emptyConfirm = await confirmPost(
      jsonRequest(
        `http://localhost/api/imports/${batchId}/confirm`,
        "POST",
        { rowIds: [] },
        "idem-e2e-empty-confirm",
      ),
      { params: Promise.resolve({ batchId }) },
    );
    expect(emptyConfirm.status).toBe(422);
    await expect(emptyConfirm.json()).resolves.toMatchObject({
      error: { code: "EMPTY_SELECTION" },
    });

    const confirmRes = await confirmPost(
      jsonRequest(
        `http://localhost/api/imports/${batchId}/confirm`,
        "POST",
        { rowIds: [row1Id, row2Id] },
        "idem-e2e-confirm",
      ),
      { params: Promise.resolve({ batchId }) },
    );
    expect(confirmRes.status).toBe(201);
    expect(confirmRes.headers.get("set-cookie")).toBeTruthy();

    /* GET /api/transactions?source=IMPORT includes newly confirmed transactions */
    const txRes = await transactionsGet(
      new Request("http://localhost/api/transactions?source=IMPORT"),
    );
    expect(txRes.status).toBe(200);
    const txList = await txRes.json();
    expect(txList.rows).toHaveLength(2);
    expect(txList.rows[0].source).toBe("IMPORT");

    /* POST /api/imports/[batchId]/undo */
    const undoRes = await undoPost(
      new Request(`http://localhost/api/imports/${batchId}/undo`, {
        method: "POST",
        headers: { "idempotency-key": "idem-e2e-undo" },
      }),
      { params: Promise.resolve({ batchId }) },
    );
    expect(undoRes.status).toBe(200);
    await expect(undoRes.json()).resolves.toMatchObject({
      batch: { status: "REVIEW" },
      restoredRows: 2,
      softDeletedTransactions: 2,
    });

    const txAfterUndo = await transactionsGet(
      new Request("http://localhost/api/transactions?source=IMPORT"),
    );
    await expect(txAfterUndo.json()).resolves.toMatchObject({ rows: [] });
  });

  it("maps parser rejections and invalid JSON to canonical error envelopes", async () => {
    const harness = buildHarness();
    vi.mocked(authenticatedRequest).mockResolvedValue(harness.context);

    const xlsmForm = new FormData();
    xlsmForm.set("file", new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], "macro.xlsm"));
    xlsmForm.set("walletId", WALLET_A);
    const macroRes = await importsPost(
      new Request("http://localhost/api/imports", {
        method: "POST",
        headers: { "idempotency-key": "idem-macro-1" },
        body: xlsmForm,
      }),
    );
    expect(macroRes.status).toBe(422);
    await expect(macroRes.json()).resolves.toMatchObject({
      error: { code: "MACRO_REJECTED", fieldErrors: { file: expect.any(Array) } },
    });

    const badJson = await batchPatch(
      new Request(`http://localhost/api/imports/${WALLET_A}`, {
        method: "PATCH",
        headers: { "idempotency-key": "idem-bad-json" },
        body: "{not-json",
      }),
      { params: Promise.resolve({ batchId: WALLET_A }) },
    );
    expect(badJson.status).toBe(400);
    await expect(badJson.json()).resolves.toMatchObject({
      error: { code: "INVALID_JSON" },
    });
  });
});
