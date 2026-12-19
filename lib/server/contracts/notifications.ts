import { z } from "zod";

/* Restrict browser push endpoints to known HTTPS push services (SSRF guard). */
const ALLOWED_PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
] as const;

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return ALLOWED_PUSH_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    );
  } catch {
    return false;
  }
}

export const pushSubscriptionInputSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .url("Alamat perangkat tidak valid.")
    .max(4096)
    .refine(isAllowedPushEndpoint, "Alamat perangkat tidak dikenali."),
  keys: z.object({
    p256dh: z.string().trim().min(16, "Kunci perangkat tidak valid.").max(255),
    auth: z.string().trim().min(8, "Kunci perangkat tidak valid.").max(255),
  }),
  userAgent: z.string().trim().max(255).optional(),
});

export const pushPreferencesSchema = z
  .object({
    notifyGmailAutoSaved: z.boolean().optional(),
    notifyGmailNeedsReview: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.notifyGmailAutoSaved !== undefined || value.notifyGmailNeedsReview !== undefined,
    "Pilih minimal satu preferensi notifikasi.",
  );

export const pushUnsubscribeSchema = z.object({
  endpoint: z.string().trim().min(10).max(4096),
});

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionInputSchema>;
export type PushPreferencesInput = z.infer<typeof pushPreferencesSchema>;
export type PushUnsubscribeInput = z.infer<typeof pushUnsubscribeSchema>;
