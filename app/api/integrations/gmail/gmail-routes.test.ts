import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { authenticatedRequest, type AuthenticatedContext } from "@/lib/server/auth";
import { encryptSecret } from "@/lib/server/crypto";
import { jakartaDateOnly } from "@/lib/server/jakarta";
import type { GmailApiProvider } from "@/lib/server/providers/gmail";
import type { GmailSlipParserProvider } from "@/lib/server/providers/gmail-parser";
import { GmailIntegrationService } from "@/lib/server/services/gmail-integration";
import { GmailSyncService } from "@/lib/server/services/gmail-sync";
import { IdempotencyService } from "@/lib/server/services/idempotency";
import type { NotificationService } from "@/lib/server/services/notifications";
import { TransactionService } from "@/lib/server/services/transaction";
import { createFakeLedger } from "@/lib/server/testing/fakes";
import {
  createFakeGmailRepository,
  createFakeGmailStore,
  seedGmailConnection,
  seedGmailSyncItem,
} from "@/lib/server/testing/gmail-fakes";
import { GET as gmailGet } from "./route";
import { GET as connectGet } from "./connect/route";
import { GET as callbackGet } from "./callback/route";
import { PATCH as connectionPatch } from "./connections/[id]/route";
import { GET as itemsGet } from "./items/route";
import { POST as confirmPost } from "./items/[id]/confirm/route";
import { POST as skipPost } from "./items/[id]/skip/route";
import { POST as walletRulePost } from "./wallet-rules/route";
import { DELETE as walletRuleDelete } from "./wallet-rules/[id]/route";

vi.mock("@/lib/server/auth", () => ({
  createServices: vi.fn(),
  authenticatedRequest: vi.fn(),
}));

const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const USER_A = "33333333-3333-4333-8333-333333333333";
const USER_B = "44444444-4444-4444-8444-444444444444";
const WALLET_A = "66666666-6666-4666-8666-666666666661";
const TODAY = jakartaDateOnly();
const ENV_KEYS = [
  "AUTH_SECRET",
  "GMAIL_CLIENT_ID",
  "GMAIL_CLIENT_SECRET",
  "GMAIL_REDIRECT_URI",
  "GMAIL_TOKEN_ENCRYPTION_KEY",
] as const;
const ORIGINAL_ENV: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

const ENCRYPTION_KEY = randomBytes(32).toString("base64");

function extraction() {
  return {
    isFinancialSlip: true,
    type: "MONEY_OUT" as const,
    amountMinor: 50_000,
    currencyCode: "IDR",
    occurredAt: TODAY,
    category: "food" as const,
    sourceInstitution: "BCA",
    accountLast4: "8821",
    merchant: "Kopi Kenangan",
    confidence: 0.92,
    notes: null,
  };
}

function fakeGmailApi(): GmailApiProvider {
  return {
    buildAuthUrl: vi.fn(
      (state: string) => `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`,
    ),
    exchangeCode: vi.fn(async () => ({
      accessToken: "access-1",
      expiresAt: new Date(Date.now() + 3_600_000),
      refreshToken: "refresh-1",
      email: "shared@gmail.com",
    })),
    refreshAccessToken: vi.fn(async () => ({
      accessToken: "access-refreshed",
      expiresAt: new Date(Date.now() + 3_600_000),
      refreshToken: null,
    })),
    revokeToken: vi.fn(async () => undefined),
    watchInbox: vi.fn(async () => ({
      historyId: "500",
      expiration: new Date(Date.now() + 7 * 86_400_000),
    })),
    stopWatch: vi.fn(async () => undefined),
    listHistoryMessages: vi.fn(async () => ({ messageIds: [], latestHistoryId: "200" })),
    listRecentMessages: vi.fn(async () => []),
    getMessage: vi.fn(async () => {
      throw new Error("not used");
    }),
    getAttachment: vi.fn(async () => new Uint8Array()),
  };
}

function jsonRequest(url: string, method: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("Gmail integration API routes", () => {
  let store: ReturnType<typeof createFakeGmailStore>;
  let repo: ReturnType<typeof createFakeGmailRepository>;
  let api: GmailApiProvider;
  let integration: GmailIntegrationService;
  let sync: GmailSyncService;
  let currentUser: string;

  beforeAll(() => {
    process.env.AUTH_SECRET = "test-secret-please-change";
    process.env.GMAIL_CLIENT_ID = "client-id";
    process.env.GMAIL_CLIENT_SECRET = "client-secret";
    process.env.GMAIL_REDIRECT_URI = "http://localhost/api/integrations/gmail/callback";
    process.env.GMAIL_TOKEN_ENCRYPTION_KEY = ENCRYPTION_KEY;
  });

  afterAll(() => {
    for (const key of ENV_KEYS) {
      if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
      else process.env[key] = ORIGINAL_ENV[key];
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    store = createFakeGmailStore();
    store.memberships.push(
      { householdId: HOUSEHOLD, userId: USER_A, status: "APPROVED" },
      { householdId: HOUSEHOLD, userId: USER_B, status: "APPROVED" },
    );
    const now = new Date();
    store.wallets.push({
      id: WALLET_A,
      householdId: HOUSEHOLD,
      createdByUserId: USER_A,
      createdByDisplayName: "Aris",
      scope: "PERSONAL",
      name: "BCA Pribadi",
      purpose: null,
      openingBalanceMinor: 0,
      officialInstitutionId: null,
      customInstitutionId: null,
      institution: { kind: "OFFICIAL", id: "inst-1", name: "Bank Central Asia", ownerUserId: null },
      archivedAt: null,
      archivedByUserId: null,
      systemKey: null,
      createdAt: now,
      updatedAt: now,
    });
    store.walletInstitutionNames.set(WALLET_A, ["Bank Central Asia"]);
    repo = createFakeGmailRepository(store);
    const { repos, transaction } = createFakeLedger(store);
    const transactions = new TransactionService(
      repos,
      transaction,
      new IdempotencyService(transaction),
    );
    api = fakeGmailApi();
    const notifications = {
      notifyGmailAutoSaved: vi.fn(async () => ({ sentCount: 1, failedCount: 0 })),
      notifyGmailNeedsReview: vi.fn(async () => ({ sentCount: 1, failedCount: 0 })),
      notifyGmailReauthRequired: vi.fn(async () => ({ sentCount: 1, failedCount: 0 })),
    } as unknown as NotificationService;
    const parser = { parse: vi.fn() } as unknown as GmailSlipParserProvider;
    integration = new GmailIntegrationService(repo, api);
    sync = new GmailSyncService(repo, transactions, notifications, api, parser);
    currentUser = USER_A;
    vi.mocked(authenticatedRequest).mockImplementation(async () => contextFor(currentUser));
  });

  function contextFor(userId: string): AuthenticatedContext {
    return {
      state: {
        user: { id: userId, email: `${userId}@example.com`, displayName: "Pengguna" },
        household: { id: HOUSEHOLD, name: "Keluarga" },
        role: "MEMBER",
        status: "APPROVED",
        nextAction: "OPEN_HOME",
      },
      userId,
      householdId: HOUSEHOLD,
      role: "MEMBER",
      sessionId: `sid-${userId}`,
      auth: {} as AuthenticatedContext["auth"],
      family: {} as AuthenticatedContext["family"],
      transactions: {} as AuthenticatedContext["transactions"],
      wallets: {} as AuthenticatedContext["wallets"],
      adjustments: {} as AuthenticatedContext["adjustments"],
      institutions: {} as AuthenticatedContext["institutions"],
      imports: {} as AuthenticatedContext["imports"],
      ocr: {} as AuthenticatedContext["ocr"],
      dashboard: {} as AuthenticatedContext["dashboard"],
      reports: {} as AuthenticatedContext["reports"],
      budget: {} as AuthenticatedContext["budget"],
      goals: {} as AuthenticatedContext["goals"],
      advisor: {} as AuthenticatedContext["advisor"],
      notifications: {} as AuthenticatedContext["notifications"],
      gmailIntegration: integration,
      gmailSync: sync,
      templates: {} as AuthenticatedContext["templates"],
      bills: {} as AuthenticatedContext["bills"],
    };
  }

  function seedUserConnection(userId = USER_A, email = "aris@gmail.com") {
    return seedGmailConnection(store, {
      householdId: HOUSEHOLD,
      userId,
      gmailEmail: email,
      accessTokenEnc: encryptSecret("access-token"),
      refreshTokenEnc: encryptSecret("refresh-token"),
      tokenExpiresAt: new Date(Date.now() + 3_600_000),
      lastHistoryId: "100",
    });
  }

  it("isolates Gmail connections, items, settings, and rules from another household member", async () => {
    const connection = seedUserConnection(USER_A);
    seedGmailSyncItem(store, {
      connectionId: connection.id,
      householdId: HOUSEHOLD,
      userId: USER_A,
      gmailMessageId: "private-msg",
      status: "NEEDS_REVIEW",
      sender: "BCA <bca@bca.co.id>",
      subject: "Slip pribadi",
      extractedJson: extraction(),
      detectedInstitutionKey: "bca",
    });
    await repo.upsertWalletRule(HOUSEHOLD, USER_A, {
      institutionKey: "bca",
      senderDomain: null,
      accountLast4: "8821",
      targetWalletId: WALLET_A,
    });
    const rule = store.gmailWalletRules[0]!;

    // User A sees their own data.
    const ownStatus = await gmailGet();
    expect(ownStatus.status).toBe(200);
    const ownBody = await ownStatus.json();
    expect(ownBody.connections).toHaveLength(1);
    expect(ownBody.walletRules).toHaveLength(1);
    expect(ownBody.pendingReviewCount).toBe(1);
    expect(JSON.stringify(ownBody)).not.toMatch(/accessToken|refreshToken|token/i);
    const ownItems = await (await itemsGet(
      new Request("http://localhost/api/integrations/gmail/items?status=NEEDS_REVIEW&limit=20"),
    )).json();
    expect(ownItems.items).toHaveLength(1);

    // Owner/member B cannot read or mutate A's Gmail data.
    currentUser = USER_B;
    const otherStatus = await gmailGet();
    await expect(otherStatus.json()).resolves.toMatchObject({
      connections: [],
      walletRules: [],
      pendingReviewCount: 0,
    });
    const otherItems = await (await itemsGet(
      new Request("http://localhost/api/integrations/gmail/items?limit=20"),
    )).json();
    expect(otherItems.items).toEqual([]);

    const patchOther = await connectionPatch(
      jsonRequest(`/api/integrations/gmail/connections/${connection.id}`, "PATCH", {
        autoSaveEnabled: false,
      }),
      params(connection.id),
    );
    expect(patchOther.status).toBe(404);

    const confirmOther = await confirmPost(
      jsonRequest(
        `/api/integrations/gmail/items/${store.gmailSyncItems[0]!.id}/confirm`,
        "POST",
        {
          type: "MONEY_OUT",
          amountMinor: 50_000,
          category: "food",
          occurredAt: TODAY,
          walletId: WALLET_A,
          rememberWalletRule: false,
        },
        { "idempotency-key": "other-key-12345678" },
      ),
      params(store.gmailSyncItems[0]!.id),
    );
    expect(confirmOther.status).toBe(404);

    const skipOther = await skipPost(
      new Request("http://localhost/x", { method: "POST" }),
      params(store.gmailSyncItems[0]!.id),
    );
    expect(skipOther.status).toBe(404);

    const deleteRuleOther = await walletRuleDelete(
      new Request("http://localhost/x", { method: "DELETE" }),
      params(rule.id),
    );
    expect(deleteRuleOther.status).toBe(404);

    // User A can still update own connection settings.
    currentUser = USER_A;
    const patchOwn = await connectionPatch(
      jsonRequest(`/api/integrations/gmail/connections/${connection.id}`, "PATCH", {
        autoSaveEnabled: false,
      }),
      params(connection.id),
    );
    expect(patchOwn.status).toBe(200);
    await expect(patchOwn.json()).resolves.toMatchObject({
      connection: { autoSaveEnabled: false },
    });
  });

  it("confirms a review item into a GMAIL transaction with idempotent replay", async () => {
    const connection = seedUserConnection(USER_A);
    const item = seedGmailSyncItem(store, {
      connectionId: connection.id,
      householdId: HOUSEHOLD,
      userId: USER_A,
      gmailMessageId: "review-confirm-1",
      status: "NEEDS_REVIEW",
      sender: "BCA <bca@bca.co.id>",
      subject: "Bukti Transfer BCA",
      extractedJson: extraction(),
      detectedInstitutionKey: "bca",
      detectedAccountLast4: "8821",
      confidence: 0.92,
    });
    const body = {
      type: "MONEY_OUT",
      amountMinor: 50_000,
      category: "food",
      occurredAt: TODAY,
      merchant: "Kopi Kenangan",
      walletId: WALLET_A,
      rememberWalletRule: true,
    };
    const key = "confirm-key-12345678";

    const first = await confirmPost(
      jsonRequest(`/api/integrations/gmail/items/${item.id}/confirm`, "POST", body, {
        "idempotency-key": key,
      }),
      params(item.id),
    );
    expect(first.status).toBe(201);
    const firstBody = await first.json();
    expect(firstBody.transaction).toMatchObject({
      source: "GMAIL",
      amountMinor: 50_000,
      wallet: { id: WALLET_A },
    });
    expect(firstBody.item).toMatchObject({ status: "CONFIRMED" });
    expect(firstBody.createdRule).toMatchObject({
      institutionKey: "bca",
      accountLast4: "8821",
      targetWalletId: WALLET_A,
    });
    expect(store.transactions).toHaveLength(1);
    expect(store.gmailWalletRules).toHaveLength(1);

    const replay = await confirmPost(
      jsonRequest(`/api/integrations/gmail/items/${item.id}/confirm`, "POST", body, {
        "idempotency-key": key,
      }),
      params(item.id),
    );
    expect(replay.status).toBe(200);
    const replayBody = await replay.json();
    expect(replayBody.transaction.id).toBe(firstBody.transaction.id);
    expect(store.transactions).toHaveLength(1);
    expect(store.gmailWalletRules).toHaveLength(1);
  });

  it("confirms a manual TRANSFER into two paired GMAIL legs via the route", async () => {
    const secondWalletId = "66666666-6666-4666-8666-666666666662";
    const baseWallet = store.wallets[0]!;
    store.wallets.push({ ...baseWallet, id: secondWalletId, name: "Jago Utama" });
    const connection = seedUserConnection(USER_A);
    const item = seedGmailSyncItem(store, {
      connectionId: connection.id,
      householdId: HOUSEHOLD,
      userId: USER_A,
      gmailMessageId: "review-transfer-1",
      status: "NEEDS_REVIEW",
      extractedJson: extraction(),
      detectedInstitutionKey: "bca",
      confidence: 0.92,
    });

    const response = await confirmPost(
      jsonRequest(
        `/api/integrations/gmail/items/${item.id}/confirm`,
        "POST",
        {
          type: "TRANSFER",
          amountMinor: 75_000,
          occurredAt: TODAY,
          merchant: "Top up Jago",
          fromWalletId: WALLET_A,
          toWalletId: secondWalletId,
        },
        { "idempotency-key": "transfer-key-12345678" },
      ),
      params(item.id),
    );

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.transaction).toMatchObject({ source: "GMAIL", type: "MONEY_OUT", category: null });
    expect(body.transactions).toHaveLength(2);
    expect(body.transactions.map((row: { type: string }) => row.type).sort()).toEqual([
      "MONEY_IN",
      "MONEY_OUT",
    ]);
    expect(body.transactions[0].transferGroupId).toBe(body.transactions[1].transferGroupId);
    expect(body.item).toMatchObject({ status: "CONFIRMED" });
    expect(body.createdRule).toBeUndefined();
    expect(store.gmailWalletRules).toHaveLength(0);

    const invalid = await confirmPost(
      jsonRequest(
        `/api/integrations/gmail/items/${item.id}/confirm`,
        "POST",
        {
          type: "TRANSFER",
          amountMinor: 75_000,
          occurredAt: TODAY,
          fromWalletId: WALLET_A,
          toWalletId: WALLET_A,
        },
      ),
      params(item.id),
    );
    expect(invalid.status).toBe(422);
  });

  it("creates and deletes wallet rules scoped to the actor", async () => {
    const created = await walletRulePost(
      jsonRequest("/api/integrations/gmail/wallet-rules", "POST", {
        institutionKey: "Bank Jago",
        accountLast4: "4821",
        targetWalletId: WALLET_A,
      }),
    );
    expect(created.status).toBe(201);
    const createdBody = await created.json();
    expect(createdBody.rule).toMatchObject({
      institutionKey: "jago",
      accountLast4: "4821",
      targetWalletId: WALLET_A,
    });

    const deleted = await walletRuleDelete(
      new Request("http://localhost/x", { method: "DELETE" }),
      params(createdBody.rule.id),
    );
    expect(deleted.status).toBe(200);
    expect(store.gmailWalletRules).toHaveLength(0);
  });

  it("redirects Gmail connect to Google and rejects a duplicate household email on callback", async () => {
    seedUserConnection(USER_A, "shared@gmail.com");
    currentUser = USER_B;

    const connect = await connectGet();
    expect(connect.status).toBe(302);
    const location = connect.headers.get("location") ?? "";
    expect(location).toContain("accounts.google.com");
    const state = new URL(location).searchParams.get("state");
    expect(state).toBeTruthy();

    vi.mocked(api.exchangeCode).mockResolvedValueOnce({
      accessToken: "access-1",
      expiresAt: new Date(Date.now() + 3_600_000),
      refreshToken: "refresh-1",
      email: "shared@gmail.com",
    });
    const callback = await callbackGet(
      new Request(
        `http://localhost/api/integrations/gmail/callback?code=code-1&state=${encodeURIComponent(state!)}`,
      ),
    );
    expect(callback.status).toBe(302);
    const redirect = callback.headers.get("location") ?? "";
    expect(redirect).toContain("/profile?gmail=error");
    expect(redirect).toContain("GMAIL_EMAIL_ALREADY_CONNECTED");
    expect(store.gmailConnections.filter((item) => item.status !== "DISCONNECTED")).toHaveLength(1);
  });
});
