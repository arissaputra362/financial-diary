"use client";

import { apiRequest } from "@/lib/api-client";

export type PushSupportState = {
  supported: boolean;
  isIos: boolean;
  isStandalone: boolean;
  needsInstall: boolean;
  permission: NotificationPermission | "unsupported";
};

export function detectPushSupport(): PushSupportState {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      supported: false,
      isIos: false,
      isStandalone: false,
      needsInstall: false,
      permission: "unsupported",
    };
  }
  const ua = navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const baseSupported =
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  const needsInstall = isIos && !standalone;
  return {
    supported: baseSupported && !needsInstall,
    isIos,
    isStandalone: standalone,
    needsInstall,
    permission: "Notification" in window ? Notification.permission : "unsupported",
  };
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index);
  }
  return output;
}

export async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  return registration;
}

export async function getBrowserPushSubscription(): Promise<PushSubscription | null> {
  const registration = await ensureServiceWorkerRegistration();
  if (!registration) return null;
  return registration.pushManager.getSubscription();
}

export async function enableBrowserPush(
  publicKey: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!("Notification" in window)) {
    return { ok: false, message: "Browser ini belum mendukung notifikasi HP." };
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return {
      ok: false,
      message:
        permission === "denied"
          ? "Izin notifikasi diblokir. Izinkan lewat pengaturan browser, lalu coba lagi."
          : "Izin notifikasi belum diberikan.",
    };
  }
  const registration = await ensureServiceWorkerRegistration();
  if (!registration) {
    return { ok: false, message: "Browser ini belum mendukung notifikasi HP." };
  }
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
      });
    } catch {
      return {
        ok: false,
        message: "Notifikasi belum bisa diaktifkan di perangkat ini. Coba lagi.",
      };
    }
  }
  const payload = subscription.toJSON();
  const p256dh = payload.keys?.p256dh;
  const auth = payload.keys?.auth;
  if (!payload.endpoint || !p256dh || !auth) {
    return { ok: false, message: "Data perangkat tidak lengkap. Coba lagi." };
  }
  const response = await apiRequest("/api/notifications/subscriptions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      endpoint: payload.endpoint,
      keys: { p256dh, auth },
      userAgent: navigator.userAgent.slice(0, 255),
    }),
  });
  if (!response.ok) {
    return {
      ok: false,
      message: response.data?.error?.message ?? "Perangkat belum bisa didaftarkan. Coba lagi.",
    };
  }
  return { ok: true };
}

export async function disableBrowserPush(): Promise<{ ok: true } | { ok: false; message: string }> {
  const registration =
    "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration("/") : null;
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  if (!subscription) return { ok: true };
  const endpoint = subscription.endpoint;
  const response = await apiRequest("/api/notifications/subscriptions", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ endpoint }),
  });
  if (!response.ok) {
    return {
      ok: false,
      message: response.data?.error?.message ?? "Notifikasi belum bisa dimatikan. Coba lagi.",
    };
  }
  await subscription.unsubscribe().catch(() => undefined);
  return { ok: true };
}
