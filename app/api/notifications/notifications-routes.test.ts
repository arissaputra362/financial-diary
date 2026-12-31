import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { authenticatedRequest, type AuthenticatedContext } from "@/lib/server/auth";
import type { WebPushProvider } from "@/lib/server/providers/web-push";
import type {
  NotificationRepository,
  PushSubscriptionRecord,
} from "@/lib/server/repositories/notifications";
import { NotificationService } from "@/lib/server/services/notifications";
import { GET as vapidGet } from "./vapid-public-key/route";
import {
  DELETE as subscriptionsDelete,
  GET as subscriptionsGet,
  PATCH as subscriptionsPatch,
  POST as subscriptionsPost,
} from "./subscriptions/route";
import { POST as testPost } from "./test/route";

vi.mock("@/lib/server/auth", () => ({
  createServices: vi.fn(),
  authenticatedRequest: vi.fn(),
}));

const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const USER_A = "33333333-3333-4333-8333-333333333333";
const USER_B = "44444444-4444-4444-8444-444444444444";

function createRepo() {
  const rows: PushSubscriptionRecord[] = [];
  let counter = 0;
  const repo: NotificationRepository = {
    async listActiveByUser(householdId, userId) {
      return rows.filter(
        (row) => row.householdId === householdId && row.userId === userId && row.revokedAt === null,
      );
    },
    async upsertSubscription(householdId, userId, data) {
      const existing = rows.find((row) => row.endpoint === data.endpoint);
      if (existing) {
        Object.assign(existing, { householdId, userId, ...data, revokedAt: null });
        return existing;
      }
      counter += 1;
      const row: PushSubscriptionRecord = {
        id: `sub-${counter}`,
        householdId,
        userId,
        endpoint: data.endpoint,
        p256dh: data.p256dh,
        auth: data.auth,
        userAgent: data.userAgent,
        notifyGmailAutoSaved: true,
        notifyGmailNeedsReview: true,
        createdAt: new Date(),
        lastUsedAt: null,
        revokedAt: null,
      };
      rows.push(row);
      return row;
    },
    async updatePreferences(householdId, userId, prefs) {
      for (const row of rows) {
        if (row.householdId === householdId && row.userId === userId && row.revokedAt === null) {
          if (prefs.notifyGmailAutoSaved !== undefined) {
            row.notifyGmailAutoSaved = prefs.notifyGmailAutoSaved;
          }
          if (prefs.notifyGmailNeedsReview !== undefined) {
            row.notifyGmailNeedsReview = prefs.notifyGmailNeedsReview;
          }
        }
      }
      const first = rows.find(
        (row) => row.householdId === householdId && row.userId === userId && row.revokedAt === null,
      );
      return {
        notifyGmailAutoSaved: prefs.notifyGmailAutoSaved ?? first?.notifyGmailAutoSaved ?? true,
        notifyGmailNeedsReview:
          prefs.notifyGmailNeedsReview ?? first?.notifyGmailNeedsReview ?? true,
      };
    },
    async revokeByEndpoint(householdId, userId, endpoint) {
      let changed = false;
      for (const row of rows) {
        if (
          row.householdId === householdId &&
          row.userId === userId &&
          row.endpoint === endpoint &&
          row.revokedAt === null
        ) {
          row.revokedAt = new Date();
          changed = true;
        }
      }
      return changed;
    },
    async revokeById(id) {
      const row = rows.find((item) => item.id === id);
      if (row && row.revokedAt === null) row.revokedAt = new Date();
    },
    async revokeAllByUser(householdId, userId) {
      for (const row of rows) {
        if (row.householdId === householdId && row.userId === userId && row.revokedAt === null) {
          row.revokedAt = new Date();
        }
      }
    },
    async touchLastUsed(id) {
      const row = rows.find((item) => item.id === id);
      if (row) row.lastUsedAt = new Date();
    },
  };
  return { repo, rows };
}

function contextFor(userId: string, service: NotificationService): AuthenticatedContext {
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
    institutions: {} as AuthenticatedContext["institutions"],
    imports: {} as AuthenticatedContext["imports"],
    ocr: {} as AuthenticatedContext["ocr"],
    dashboard: {} as AuthenticatedContext["dashboard"],
    reports: {} as AuthenticatedContext["reports"],
    budget: {} as AuthenticatedContext["budget"],
    goals: {} as AuthenticatedContext["goals"],
    advisor: {} as AuthenticatedContext["advisor"],
    notifications: service,
    gmailIntegration: {} as AuthenticatedContext["gmailIntegration"],
    gmailSync: {} as AuthenticatedContext["gmailSync"],
    adjustments: {} as AuthenticatedContext["adjustments"],
    templates: {} as AuthenticatedContext["templates"],
    bills: {} as AuthenticatedContext["bills"],
  };
}

function jsonRequest(url: string, method: string, body: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const SUBSCRIPTION_BODY = {
  endpoint: "https://fcm.googleapis.com/fcm/send/device-a",
  keys: { p256dh: "p256dh-key-1234567890", auth: "auth-secret-1234" },
  userAgent: "Chrome Android",
};

describe("Notification API routes", () => {
  let fakeRepo: ReturnType<typeof createRepo>;
  let send: ReturnType<typeof vi.fn>;
  let service: NotificationService;
  let currentUser: string;

  beforeAll(() => {
    process.env.AUTH_SECRET = "test-secret-please-change";
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "test-public-key";
    process.env.VAPID_PRIVATE_KEY = "test-private-key";
    process.env.VAPID_SUBJECT = "mailto:test@example.com";
  });

  beforeEach(() => {
    vi.clearAllMocks();
    fakeRepo = createRepo();
    send = vi.fn(async () => ({ ok: true as const }));
    const provider: WebPushProvider = {
      isConfigured: () => true,
      send: send as unknown as WebPushProvider["send"],
    };
    service = new NotificationService(fakeRepo.repo, provider);
    currentUser = USER_A;
    vi.mocked(authenticatedRequest).mockImplementation(async () =>
      contextFor(currentUser, service),
    );
  });

  it("returns the VAPID public key and enabled flag for an approved session", async () => {
    const response = await vapidGet();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      publicKey: "test-public-key",
      enabled: true,
    });
  });

  it("subscribes, updates preferences, sends a test push, and unsubscribes this device", async () => {
    const created = await subscriptionsPost(
      jsonRequest("/api/notifications/subscriptions", "POST", SUBSCRIPTION_BODY),
    );
    expect(created.status).toBe(201);
    expect((await created.json()).subscription).toMatchObject({ userAgent: "Chrome Android" });

    const listed = await subscriptionsGet();
    expect(listed.status).toBe(200);
    await expect(listed.json()).resolves.toMatchObject({
      subscriptions: [{ userAgent: "Chrome Android" }],
      preferences: { notifyGmailAutoSaved: true, notifyGmailNeedsReview: true },
    });

    const patched = await subscriptionsPatch(
      jsonRequest("/api/notifications/subscriptions", "PATCH", {
        notifyGmailAutoSaved: false,
      }),
    );
    expect(patched.status).toBe(200);
    await expect(patched.json()).resolves.toEqual({
      preferences: { notifyGmailAutoSaved: false, notifyGmailNeedsReview: true },
    });

    const tested = await testPost();
    expect(tested.status).toBe(200);
    await expect(tested.json()).resolves.toEqual({ sentCount: 1, failedCount: 0 });
    expect(send).toHaveBeenCalledTimes(1);

    const removed = await subscriptionsDelete(
      jsonRequest("/api/notifications/subscriptions", "DELETE", {
        endpoint: SUBSCRIPTION_BODY.endpoint,
      }),
    );
    expect(removed.status).toBe(200);
    await expect(removed.json()).resolves.toEqual({ revoked: true });
    expect(fakeRepo.rows[0]?.revokedAt).not.toBeNull();

    const after = await subscriptionsGet();
    await expect(after.json()).resolves.toMatchObject({ subscriptions: [] });
  });

  it("prevents user B from revoking user A's subscription", async () => {
    await subscriptionsPost(
      jsonRequest("/api/notifications/subscriptions", "POST", SUBSCRIPTION_BODY),
    );
    currentUser = USER_B;

    const response = await subscriptionsDelete(
      jsonRequest("/api/notifications/subscriptions", "DELETE", {
        endpoint: SUBSCRIPTION_BODY.endpoint,
      }),
    );
    expect(response.status).toBe(200);
    expect(fakeRepo.rows[0]?.userId).toBe(USER_A);
    expect(fakeRepo.rows[0]?.revokedAt).toBeNull();

    const listedForB = await subscriptionsGet();
    await expect(listedForB.json()).resolves.toMatchObject({ subscriptions: [] });
  });

  it("returns 422 for malformed subscription input and arbitrary push endpoints (SSRF guard)", async () => {
    const malformed = await subscriptionsPost(
      jsonRequest("/api/notifications/subscriptions", "POST", {
        endpoint: "not-a-url",
        keys: { p256dh: "x", auth: "y" },
      }),
    );
    expect(malformed.status).toBe(422);
    await expect(malformed.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });

    for (const endpoint of [
      "https://push.example/device-a",
      "http://169.254.169.254/latest/meta-data",
      "https://evil.example/fcm.googleapis.com",
    ]) {
      const rejected = await subscriptionsPost(
        jsonRequest("/api/notifications/subscriptions", "POST", {
          endpoint,
          keys: { p256dh: "p256dh-key-1234567890", auth: "auth-secret-1234" },
        }),
      );
      expect(rejected.status).toBe(422);
    }
  });
});
