import type { Db } from "./types";

export interface NotificationPreferences {
  notifyGmailAutoSaved: boolean;
  notifyGmailNeedsReview: boolean;
}

export interface PushSubscriptionRecord extends NotificationPreferences {
  id: string;
  householdId: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export interface NotificationRepository {
  listActiveByUser(householdId: string, userId: string): Promise<PushSubscriptionRecord[]>;
  upsertSubscription(
    householdId: string,
    userId: string,
    data: { endpoint: string; p256dh: string; auth: string; userAgent: string | null },
  ): Promise<PushSubscriptionRecord>;
  updatePreferences(
    householdId: string,
    userId: string,
    prefs: Partial<NotificationPreferences>,
  ): Promise<NotificationPreferences>;
  revokeByEndpoint(householdId: string, userId: string, endpoint: string): Promise<boolean>;
  revokeById(id: string): Promise<void>;
  revokeAllByUser(householdId: string, userId: string): Promise<void>;
  touchLastUsed(id: string): Promise<void>;
}

export function createNotificationRepository(db: Db): NotificationRepository {
  return {
    async listActiveByUser(householdId, userId) {
      return db.pushSubscription.findMany({
        where: { householdId, userId, revokedAt: null },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
    },
    async upsertSubscription(householdId, userId, data) {
      const existing = await db.pushSubscription.findUnique({ where: { endpoint: data.endpoint } });
      if (existing) {
        return db.pushSubscription.update({
          where: { id: existing.id },
          data: {
            householdId,
            userId,
            p256dh: data.p256dh,
            auth: data.auth,
            userAgent: data.userAgent,
            revokedAt: null,
          },
        });
      }
      return db.pushSubscription.create({
        data: {
          householdId,
          userId,
          endpoint: data.endpoint,
          p256dh: data.p256dh,
          auth: data.auth,
          userAgent: data.userAgent,
        },
      });
    },
    async updatePreferences(householdId, userId, prefs) {
      await db.pushSubscription.updateMany({
        where: { householdId, userId, revokedAt: null },
        data: {
          ...(prefs.notifyGmailAutoSaved !== undefined
            ? { notifyGmailAutoSaved: prefs.notifyGmailAutoSaved }
            : {}),
          ...(prefs.notifyGmailNeedsReview !== undefined
            ? { notifyGmailNeedsReview: prefs.notifyGmailNeedsReview }
            : {}),
        },
      });
      const first = await db.pushSubscription.findFirst({
        where: { householdId, userId, revokedAt: null },
        orderBy: { createdAt: "asc" },
      });
      return {
        notifyGmailAutoSaved: prefs.notifyGmailAutoSaved ?? first?.notifyGmailAutoSaved ?? true,
        notifyGmailNeedsReview: prefs.notifyGmailNeedsReview ?? first?.notifyGmailNeedsReview ?? true,
      };
    },
    async revokeByEndpoint(householdId, userId, endpoint) {
      const result = await db.pushSubscription.updateMany({
        where: { householdId, userId, endpoint, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return result.count > 0;
    },
    async revokeById(id) {
      await db.pushSubscription.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    },
    async revokeAllByUser(householdId, userId) {
      await db.pushSubscription.updateMany({
        where: { householdId, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    },
    async touchLastUsed(id) {
      await db.pushSubscription.updateMany({
        where: { id },
        data: { lastUsedAt: new Date() },
      });
    },
  };
}
