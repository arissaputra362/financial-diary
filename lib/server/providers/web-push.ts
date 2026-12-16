import { sendNotification, setVapidDetails } from "web-push";

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag: string;
  icon?: string;
};

export type PushTarget = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

export type WebPushResult =
  | { ok: true }
  | { ok: false; gone: boolean; statusCode?: number };

export interface WebPushProvider {
  isConfigured(): boolean;
  send(subscription: PushTarget, payload: PushPayload): Promise<WebPushResult>;
}

export function isWebPushConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY &&
      process.env.VAPID_PRIVATE_KEY &&
      process.env.VAPID_SUBJECT,
  );
}

export function getVapidPublicKey(): string | null {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null;
}

export function createWebPushProvider(): WebPushProvider {
  return {
    isConfigured: isWebPushConfigured,
    async send(subscription, payload) {
      if (!isWebPushConfigured()) {
        return { ok: false, gone: false, statusCode: 503 };
      }
      setVapidDetails(
        process.env.VAPID_SUBJECT!,
        process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
        process.env.VAPID_PRIVATE_KEY!,
      );
      try {
        await sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: subscription.keys,
          },
          JSON.stringify({ icon: "/icon-192.png", ...payload }),
          { TTL: 86_400, urgency: payload.tag.includes("review") ? "high" : "normal" },
        );
        return { ok: true };
      } catch (error) {
        const statusCode =
          typeof error === "object" && error !== null && "statusCode" in error
            ? Number((error as { statusCode?: unknown }).statusCode)
            : undefined;
        const gone = statusCode === 404 || statusCode === 410;
        console.error("[web-push] send failed", {
          statusCode: statusCode ?? null,
          gone,
        });
        return {
          ok: false,
          gone,
          ...(statusCode !== undefined && Number.isFinite(statusCode) ? { statusCode } : {}),
        };
      }
    },
  };
}
