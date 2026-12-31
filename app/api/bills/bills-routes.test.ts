import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { authenticatedRequest, type AuthenticatedContext } from "@/lib/server/auth";
import type {
  BudgetCycleRepository,
  BudgetCycleSettingsRecord,
  PersonalBudgetCycleRepository,
} from "@/lib/server/repositories/ledger";
import { IdempotencyService } from "@/lib/server/services/idempotency";
import { PeriodService } from "@/lib/server/services/period";
import { RecurringBillService } from "@/lib/server/services/bills";
import { createFakeLedger, createFakeStore, type FakeStore } from "@/lib/server/testing/fakes";
import { POST as billsPost } from "./route";
import { POST as payPost } from "./[id]/pay/route";
import { POST as undoPayPost } from "./[id]/undo-pay/route";

vi.mock("@/lib/server/auth", () => ({
  createServices: vi.fn(),
  authenticatedRequest: vi.fn(),
}));

const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
const W_SHARED = "66666666-6666-4666-8666-666666666666";
const W_MEMBER = "88888888-8888-4888-8888-888888888888";

function seedWallet(store: FakeStore, id: string, owner: string, scope: "SHARING" | "PERSONAL") {
  store.wallets.push({
    id,
    householdId: HOUSEHOLD,
    createdByUserId: owner,
    createdByDisplayName: owner === OWNER_ID ? "Owner" : "Member",
    scope,
    name: `Dompet ${id.slice(0, 4)}`,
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
  });
}

function buildHarness(role = "OWNER", userId = OWNER_ID) {
  const store = createFakeStore();
  seedWallet(store, W_SHARED, OWNER_ID, "SHARING");
  seedWallet(store, W_MEMBER, MEMBER_ID, "PERSONAL");
  const { repos, transaction } = createFakeLedger(store);
  let householdSettings: BudgetCycleSettingsRecord | null = null;
  const householdCycles: BudgetCycleRepository = {
    async findHousehold() {
      return householdSettings;
    },
    async updateHousehold(_id, input) {
      householdSettings = { ...input };
    },
  };
  const personalCycles: PersonalBudgetCycleRepository = {
    async findByUser() {
      return null;
    },
    async updateUser() {
      return undefined;
    },
  };
  const bills = new RecurringBillService(
    repos,
    transaction,
    new IdempotencyService(transaction),
    new PeriodService(),
    householdCycles,
    personalCycles,
  );
  const context: AuthenticatedContext = {
    state: {
      user: { id: userId, email: "ana@example.com", displayName: "Ana" },
      household: { id: HOUSEHOLD, name: "Keluarga Ana" },
      role,
      status: "APPROVED",
      nextAction: "OPEN_HOME",
    },
    userId,
    householdId: HOUSEHOLD,
    role,
    sessionId: "sid-1",
    auth: {} as AuthenticatedContext["auth"],
    family: {} as AuthenticatedContext["family"],
    transactions: {} as AuthenticatedContext["transactions"],
    wallets: {} as AuthenticatedContext["wallets"],
    institutions: {} as AuthenticatedContext["institutions"],
    imports: {} as AuthenticatedContext["imports"],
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
    bills,
    adjustments: {} as AuthenticatedContext["adjustments"],
  };
  return { context, store };
}

function postRequest(url: string, body: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": "key-bill-route-0001" },
    body: JSON.stringify(body),
  });
}

beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret-please-change";
});

describe("POST /api/bills (Retention Phase 1)", () => {
  let harness: ReturnType<typeof buildHarness>;
  beforeEach(() => {
    vi.clearAllMocks();
    harness = buildHarness();
    vi.mocked(authenticatedRequest).mockResolvedValue(harness.context);
  });

  it("accepts scope SHARED from the create form and stores a SHARING bill", async () => {
    const response = await billsPost(
      postRequest("/api/bills", {
        scope: "SHARED",
        name: "Wi-Fi Biznet",
        amountMinor: 375_000,
        dueDay: 20,
        category: "bills",
        walletId: W_SHARED,
      }),
    );
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.bill).toMatchObject({ scope: "SHARING", name: "Wi-Fi Biznet" });
    expect(harness.store.recurringBills[0]?.scope).toBe("SHARING");
  });

  it("accepts scope PERSONAL and stores a PERSONAL bill", async () => {
    const memberHarness = buildHarness("MEMBER", MEMBER_ID);
    vi.mocked(authenticatedRequest).mockResolvedValue(memberHarness.context);
    const response = await billsPost(
      postRequest("/api/bills", {
        scope: "PERSONAL",
        name: "Paket data",
        amountMinor: 65_000,
        dueDay: 4,
        category: "bills",
        walletId: W_MEMBER,
      }),
    );
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.bill).toMatchObject({ scope: "PERSONAL", name: "Paket data" });
    expect(memberHarness.store.recurringBills[0]?.scope).toBe("PERSONAL");
  });

  it("rejects an unknown scope (e.g. the wallet enum value SHARING) with 422", async () => {
    const response = await billsPost(
      postRequest("/api/bills", {
        scope: "SHARING",
        name: "Salah",
        amountMinor: 10_000,
        dueDay: 4,
        category: "bills",
        walletId: W_SHARED,
      }),
    );
    expect(response.status).toBe(422);
  });

  it("returns paidThisPeriod true from pay and false after undo-pay", async () => {
    const created = await billsPost(
      postRequest("/api/bills", {
        scope: "SHARED",
        name: "Listrik",
        amountMinor: 420_000,
        dueDay: 20,
        category: "bills",
        walletId: W_SHARED,
      }),
    );
    const { bill } = await created.json();
    const params = { params: Promise.resolve({ id: bill.id as string }) };
    const paid = await payPost(postRequest(`/api/bills/${bill.id}/pay`, {}), params);
    expect(paid.status).toBe(201);
    const paidBody = await paid.json();
    expect(paidBody.bill.paidThisPeriod).toBe(true);
    expect(paidBody.transaction.amountMinor).toBe(420_000);
    const undone = await undoPayPost(new Request("http://localhost/x", { method: "POST" }), params);
    expect(undone.status).toBe(200);
    const undoneBody = await undone.json();
    expect(undoneBody.bill.paidThisPeriod).toBe(false);
  });
});
