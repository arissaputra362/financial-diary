import { formatIDR } from "@/lib/format";
import type {
  NotificationPreferencesDTO,
  NotificationStatusDTO,
  PushSubscriptionDTO,
} from "@/types/api";
import type { PushPreferencesInput, PushSubscriptionInput } from "../contracts/notifications";
import type { WebPushProvider } from "../providers/web-push";
import { getVapidPublicKey, isWebPushConfigured } from "../providers/web-push";
import type {
  NotificationPreferences,
  NotificationRepository,
  PushSubscriptionRecord,
} from "../repositories/notifications";
import type { ServiceResult } from "./types";

export type NotificationActor = { userId: string; householdId: string };

function toSubscriptionDTO(row: PushSubscriptionRecord): PushSubscriptionDTO {
  return {
    id: row.id,
    endpoint: row.endpoint,
    userAgent: row.userAgent,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
  };
}

function preferencesOf(rows: PushSubscriptionRecord[], fallback?: NotificationPreferences): NotificationPreferencesDTO {
  const first = rows[0];
  return {
    notifyGmailAutoSaved:
      fallback?.notifyGmailAutoSaved ?? first?.notifyGmailAutoSaved ?? true,
    notifyGmailNeedsReview:
      fallback?.notifyGmailNeedsReview ?? first?.notifyGmailNeedsReview ?? true,
  };
}

export class NotificationService {
  constructor(
    private readonly repo: NotificationRepository,
    private readonly provider: WebPushProvider,
  ) {}

  async list(actor: NotificationActor): Promise<NotificationStatusDTO> {
    const rows = await this.repo.listActiveByUser(actor.householdId, actor.userId);
    return {
      publicKey: getVapidPublicKey(),
      enabled: isWebPushConfigured(),
      subscriptions: rows.map(toSubscriptionDTO),
      preferences: preferencesOf(rows),
    };
  }

  async subscribe(actor: NotificationActor, input: PushSubscriptionInput): Promise<ServiceResult> {
    const row = await this.repo.upsertSubscription(actor.householdId, actor.userId, {
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      userAgent: input.userAgent ?? null,
    });
    return { status: 201, body: { subscription: toSubscriptionDTO(row) } };
  }

  async unsubscribe(actor: NotificationActor, endpoint: string): Promise<ServiceResult> {
    await this.repo.revokeByEndpoint(actor.householdId, actor.userId, endpoint);
    return { status: 200, body: { revoked: true } };
  }

  async updatePreferences(
    actor: NotificationActor,
    prefs: PushPreferencesInput,
  ): Promise<ServiceResult> {
    const preferences = await this.repo.updatePreferences(actor.householdId, actor.userId, prefs);
    return { status: 200, body: { preferences } };
  }

  async sendTest(actor: NotificationActor): Promise<ServiceResult> {
    const rows = await this.repo.listActiveByUser(actor.householdId, actor.userId);
    const result = await this.deliver(rows, {
      title: "Notifikasi uji coba",
      body: "Kabar dari Financial Diary akan muncul di HP ini saat slip baru tercatat.",
      url: "/profile",
      tag: "test-notification",
      icon: "/icon-192.png",
    });
    return { status: 200, body: result };
  }

  async notifyGmailAutoSaved(
    actor: NotificationActor,
    summary: {
      transactionId: string;
      amountMinor: number;
      merchant: string | null;
      walletName: string;
      type?: "MONEY_IN" | "MONEY_OUT";
    },
  ): Promise<{ sentCount: number; failedCount: number }> {
    const rows = (await this.repo.listActiveByUser(actor.householdId, actor.userId)).filter(
      (row) => row.notifyGmailAutoSaved,
    );
    const label = summary.merchant?.trim() || summary.walletName;
    const direction = summary.type === "MONEY_OUT" ? "Keluar dari" : "Masuk ke";
    return this.deliver(rows, {
      title: `Tercatat ${formatIDR(summary.amountMinor)} (${label})`,
      body: `${direction} ${summary.walletName}. Ketuk untuk cek atau ubah.`,
      url: `/transactions?highlight=${summary.transactionId}`,
      tag: `gmail-auto-${summary.transactionId}`,
    });
  }

  async notifyGmailNeedsReview(
    actor: NotificationActor,
    summary: { itemId: string; amountMinor: number | null; institution: string | null; currencyCode?: string | null },
  ): Promise<{ sentCount: number; failedCount: number }> {
    const rows = (await this.repo.listActiveByUser(actor.householdId, actor.userId)).filter(
      (row) => row.notifyGmailNeedsReview,
    );
    const amountLabel =
      summary.amountMinor === null
        ? "Nominal belum terbaca"
        : summary.currencyCode && summary.currencyCode !== "IDR"
          ? `${summary.currencyCode} ${summary.amountMinor}`
          : formatIDR(summary.amountMinor);
    const source = summary.institution?.trim();
    return this.deliver(rows, {
      title: "1 slip baru perlu dicek",
      body: `${source ? `${source} ` : ""}${amountLabel}. Ketuk untuk konfirmasi.`,
      url: `/transactions?gmailItem=${summary.itemId}`,
      tag: `gmail-review-${summary.itemId}`,
    });
  }

  async notifyGmailReauthRequired(actor: NotificationActor): Promise<{ sentCount: number; failedCount: number }> {
    const rows = await this.repo.listActiveByUser(actor.householdId, actor.userId);
    return this.deliver(rows, {
      title: "Sambungkan ulang Gmail",
      body: "Izin baca Gmail sudah berakhir. Ketuk untuk menyambungkan lagi.",
      url: "/profile?gmail=reauth",
      tag: "gmail-reauth",
    });
  }

  private async deliver(
    rows: PushSubscriptionRecord[],
    payload: { title: string; body: string; url: string; tag: string; icon?: string },
  ): Promise<{ sentCount: number; failedCount: number }> {
    if (process.env.NODE_ENV !== "production") {
      const mockUrl = process.env.PUSH_MOCK_WEBHOOK_URL?.trim();
      if (mockUrl) {
        try {
          const parsed = new URL(mockUrl);
          if (
            parsed.protocol === "http:" &&
            (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
          ) {
            await fetch(parsed.toString(), {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                ...payload,
                deviceCount: rows.length,
                sentAt: new Date().toISOString(),
              }),
            });
          }
        } catch {
          /* Local mock push sink is best-effort only. */
        }
      }
    }
    let sentCount = 0;
    let failedCount = 0;
    for (const row of rows) {
      const result = await this.provider.send(
        {
          endpoint: row.endpoint,
          keys: { p256dh: row.p256dh, auth: row.auth },
        },
        payload,
      );
      if (result.ok) {
        sentCount += 1;
        await this.repo.touchLastUsed(row.id);
      } else {
        failedCount += 1;
        if (result.gone) await this.repo.revokeById(row.id);
      }
    }
    return { sentCount, failedCount };
  }
}
