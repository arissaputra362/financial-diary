import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WebPushProvider } from "../providers/web-push";
import type {
  NotificationPreferences,
  NotificationRepository,
  PushSubscriptionRecord,
} from "../repositories/notifications";
import { NotificationService } from "./notifications";

const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const USER_A = "33333333-3333-4333-8333-333333333333";
const USER_B = "44444444-4444-4444-8444-444444444444";

function createFakeNotificationRepo() {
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
        Object.assign(existing, {
          householdId,
          userId,
          p256dh: data.p256dh,
          auth: data.auth,
          userAgent: data.userAgent,
          revokedAt: null,
        });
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
        notifyGmailNeedsReview: prefs.notifyGmailNeedsReview ?? first?.notifyGmailNeedsReview ?? true,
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
  return { repo, rows: () => rows };
}

function seedSubscription(
  repo: NotificationRepository,
  overrides: Partial<PushSubscriptionRecord> = {},
): Promise<PushSubscriptionRecord> {
  return repo.upsertSubscription(overrides.householdId ?? HOUSEHOLD, overrides.userId ?? USER_A, {
    endpoint: overrides.endpoint ?? `https://push.example/${Math.random()}`,
    p256dh: overrides.p256dh ?? "p256dh-key-1234567890",
    auth: overrides.auth ?? "auth-secret-1234",
    userAgent: overrides.userAgent ?? "Chrome Android",
  });
}

describe("NotificationService", () => {
  let fakeRepo: ReturnType<typeof createFakeNotificationRepo>;
  let send: ReturnType<typeof vi.fn>;
  let provider: WebPushProvider;
  let service: NotificationService;

  beforeEach(() => {
    fakeRepo = createFakeNotificationRepo();
    send = vi.fn<WebPushProvider["send"]>(async () => ({ ok: true as const }));
    provider = {
      isConfigured: () => true,
      send: send as unknown as WebPushProvider["send"],
    };
    service = new NotificationService(fakeRepo.repo, provider);
  });

  it("sends test notifications to every active device and touches lastUsedAt", async () => {
    await seedSubscription(fakeRepo.repo, { endpoint: "https://push.example/phone" });
    await seedSubscription(fakeRepo.repo, { endpoint: "https://push.example/tablet" });

    const result = await service.sendTest({ userId: USER_A, householdId: HOUSEHOLD });

    expect(result).toEqual({ status: 200, body: { sentCount: 2, failedCount: 0 } });
    expect(send).toHaveBeenCalledTimes(2);
    expect(fakeRepo.rows().every((row) => row.lastUsedAt !== null)).toBe(true);
  });

  it("auto-revokes a subscription when push returns 404/410 Gone", async () => {
    await seedSubscription(fakeRepo.repo, { endpoint: "https://push.example/dead" });
    send.mockResolvedValueOnce({ ok: false, gone: true, statusCode: 410 });

    const result = await service.sendTest({ userId: USER_A, householdId: HOUSEHOLD });

    expect(result).toEqual({ status: 200, body: { sentCount: 0, failedCount: 1 } });
    expect(fakeRepo.rows()[0]?.revokedAt).not.toBeNull();
    await service.sendTest({ userId: USER_A, householdId: HOUSEHOLD });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("respects notification preferences per device", async () => {
    const enabled = await seedSubscription(fakeRepo.repo, {
      endpoint: "https://push.example/on",
    });
    await seedSubscription(fakeRepo.repo, { endpoint: "https://push.example/off" });
    await fakeRepo.repo.updatePreferences(HOUSEHOLD, USER_A, { notifyGmailAutoSaved: true });
    // Turn auto-saved off for the second device only.
    const rows = fakeRepo.rows();
    const second = rows.find((row) => row.endpoint === "https://push.example/off")!;
    second.notifyGmailAutoSaved = false;

    const result = await service.notifyGmailAutoSaved(
      { userId: USER_A, householdId: HOUSEHOLD },
      {
        transactionId: "tx-1",
        amountMinor: 45_000,
        merchant: "Kopi Kenangan",
        walletName: "BCA Pribadi",
      },
    );

    expect(result).toEqual({ sentCount: 1, failedCount: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toMatchObject({
      endpoint: "https://push.example/on",
    });
    expect(send.mock.calls[0]?.[1]).toMatchObject({
      title: "Tercatat Rp45.000 (Kopi Kenangan)",
      body: "Masuk ke BCA Pribadi. Ketuk untuk cek atau ubah.",
      url: "/transactions?highlight=tx-1",
    });
    expect(enabled.id).toBeTruthy();
  });

  it("uses outgoing copy for MONEY_OUT auto-saved notifications", async () => {
    await seedSubscription(fakeRepo.repo, { endpoint: "https://push.example/out" });

    await service.notifyGmailAutoSaved(
      { userId: USER_A, householdId: HOUSEHOLD },
      {
        transactionId: "tx-2",
        amountMinor: 75_000,
        merchant: "Kopi Kenangan",
        walletName: "BCA Pribadi",
        type: "MONEY_OUT",
      },
    );

    expect(send.mock.calls[0]?.[1]).toMatchObject({
      title: "Tercatat Rp75.000 (Kopi Kenangan)",
      body: "Keluar dari BCA Pribadi. Ketuk untuk cek atau ubah.",
      url: "/transactions?highlight=tx-2",
    });
  });

  it("keeps incoming copy for MONEY_IN and unspecified auto-saved notifications", async () => {
    await seedSubscription(fakeRepo.repo, { endpoint: "https://push.example/in" });

    await service.notifyGmailAutoSaved(
      { userId: USER_A, householdId: HOUSEHOLD },
      {
        transactionId: "tx-3",
        amountMinor: 90_000,
        merchant: null,
        walletName: "Jago Utama",
        type: "MONEY_IN",
      },
    );
    expect(send.mock.calls[0]?.[1]).toMatchObject({
      body: "Masuk ke Jago Utama. Ketuk untuk cek atau ubah.",
    });

    await service.notifyGmailAutoSaved(
      { userId: USER_A, householdId: HOUSEHOLD },
      { transactionId: "tx-4", amountMinor: 10_000, merchant: null, walletName: "Dompet" },
    );
    expect(send.mock.calls[1]?.[1]).toMatchObject({
      body: "Masuk ke Dompet. Ketuk untuk cek atau ubah.",
    });
  });

  it("sends needs-review notifications only to opted-in devices with a deep link", async () => {
    await seedSubscription(fakeRepo.repo, { endpoint: "https://push.example/on" });
    await seedSubscription(fakeRepo.repo, { endpoint: "https://push.example/off" });
    fakeRepo.rows().find((row) => row.endpoint === "https://push.example/off")!.notifyGmailNeedsReview = false;

    const result = await service.notifyGmailNeedsReview(
      { userId: USER_A, householdId: HOUSEHOLD },
      { itemId: "item-1", amountMinor: 125_000, institution: "Mandiri", currencyCode: "IDR" },
    );

    expect(result).toEqual({ sentCount: 1, failedCount: 0 });
    expect(send.mock.calls[0]?.[1]).toMatchObject({
      title: "1 slip baru perlu dicek",
      body: "Mandiri Rp125.000. Ketuk untuk konfirmasi.",
      url: "/transactions?gmailItem=item-1",
    });
  });

  it("scopes unsubscribe and preferences to the actor household/user", async () => {
    const row = await seedSubscription(fakeRepo.repo, {
      userId: USER_A,
      endpoint: "https://push.example/a",
    });

    const otherUnsubscribe = await service.unsubscribe(
      { userId: USER_B, householdId: HOUSEHOLD },
      row.endpoint,
    );
    expect(otherUnsubscribe.status).toBe(200);
    expect(fakeRepo.rows()[0]?.revokedAt).toBeNull();

    await service.updatePreferences({ userId: USER_B, householdId: HOUSEHOLD }, {
      notifyGmailNeedsReview: false,
    });
    expect(fakeRepo.rows()[0]?.notifyGmailNeedsReview).toBe(true);

    await service.updatePreferences({ userId: USER_A, householdId: HOUSEHOLD }, {
      notifyGmailNeedsReview: false,
      notifyGmailAutoSaved: false,
    } satisfies Partial<NotificationPreferences>);
    expect(fakeRepo.rows()[0]).toMatchObject({
      notifyGmailNeedsReview: false,
      notifyGmailAutoSaved: false,
    });
  });

  it("isolates auto-saved notifications to the owner devices only", async () => {
    await seedSubscription(fakeRepo.repo, { userId: USER_A, endpoint: "https://push.example/a" });
    await seedSubscription(fakeRepo.repo, { userId: USER_B, endpoint: "https://push.example/b" });

    await service.notifyGmailAutoSaved(
      { userId: USER_A, householdId: HOUSEHOLD },
      { transactionId: "tx-9", amountMinor: 20_000, merchant: null, walletName: "Dompet" },
    );

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toMatchObject({ endpoint: "https://push.example/a" });
  });
});
