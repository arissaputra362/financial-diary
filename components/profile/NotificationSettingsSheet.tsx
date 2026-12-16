"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BellRing, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FeedbackBox, type FeedbackMessage } from "@/components/ui/FeedbackBox";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { apiRequest } from "@/lib/api-client";
import {
  detectPushSupport,
  disableBrowserPush,
  enableBrowserPush,
  getBrowserPushSubscription,
  type PushSupportState,
} from "@/lib/pwa/push";
import type {
  NotificationPreferencesDTO,
  NotificationStatusDTO,
  PushSubscriptionDTO,
} from "@/types/api";
type LoadedStatus = {
  publicKey: string | null;
  enabled: boolean;
  subscriptions: PushSubscriptionDTO[];
  preferences: NotificationPreferencesDTO;
};

export function NotificationSettingsSheet({
  open,
  onClose,
  onOpenGmail,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  onOpenGmail?: () => void;
  onChanged?: () => void;
}) {
  const [status, setStatus] = useState<LoadedStatus | null>(null);
  const [browserSubscribed, setBrowserSubscribed] = useState(false);
  const [browserEndpoint, setBrowserEndpoint] = useState<string | null>(null);
  const [support, setSupport] = useState<PushSupportState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [keyResponse, subscriptionResponse, browserSubscription] = await Promise.all([
        apiRequest<{ publicKey: string | null; enabled: boolean }>(
          "/api/notifications/vapid-public-key",
        ),
        apiRequest<Pick<NotificationStatusDTO, "subscriptions" | "preferences">>(
          "/api/notifications/subscriptions",
        ),
        getBrowserPushSubscription().catch(() => null),
      ]);
      if (!keyResponse.ok || !subscriptionResponse.ok) {
        setError(
          keyResponse.data?.error?.message ??
            subscriptionResponse.data?.error?.message ??
            "Pengaturan notifikasi belum bisa dimuat.",
        );
        return;
      }
      setStatus({
        publicKey: keyResponse.data?.publicKey ?? null,
        enabled: keyResponse.data?.enabled ?? false,
        subscriptions: subscriptionResponse.data?.subscriptions ?? [],
        preferences:
          subscriptionResponse.data?.preferences ?? {
            notifyGmailAutoSaved: true,
            notifyGmailNeedsReview: true,
          },
      });
      setBrowserSubscribed(Boolean(browserSubscription));
      setBrowserEndpoint(browserSubscription?.endpoint ?? null);
    } catch {
      setError("Koneksi bermasalah. Pengaturan notifikasi belum bisa dimuat.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupport(detectPushSupport());
    setFeedback(null);
    void load();
  }, [open, load]);

  const reload = useCallback(async () => {
    await load();
    onChanged?.();
  }, [load, onChanged]);

  const activeHere = Boolean(
    status &&
      browserSubscribed &&
      browserEndpoint &&
      status.subscriptions.some((subscription) => subscription.endpoint === browserEndpoint),
  );

  const handleToggleDevice = async (next: boolean) => {
    if (!status) return;
    setFeedback(null);
    if (next) {
      if (!support || !support.supported) {
        setFeedback({
          tone: "warning",
          message: support?.needsInstall
            ? "Pasang Financial Diary ke Layar Utama dulu, lalu buka dari ikonnya untuk menyalakan notifikasi."
            : "Browser ini belum mendukung notifikasi HP.",
        });
        return;
      }
      if (!status.enabled || !status.publicKey) {
        setFeedback({
          tone: "error",
          message: "Notifikasi HP belum dikonfigurasi di server. Hubungi pengelola aplikasi.",
        });
        return;
      }
      if (support.permission === "denied") {
        setFeedback({
          tone: "error",
          message:
            "Izin notifikasi diblokir. Buka pengaturan situs di browser, izinkan notifikasi, lalu coba lagi.",
        });
        return;
      }
      setBusy("device");
      try {
        const result = await enableBrowserPush(status.publicKey);
        if (!result.ok) {
          setFeedback({ tone: "error", message: result.message });
          return;
        }
        setFeedback({ tone: "success", message: "Notifikasi HP aktif di perangkat ini." });
        await reload();
      } catch {
        setFeedback({ tone: "error", message: "Koneksi bermasalah. Notifikasi belum bisa diaktifkan." });
      } finally {
        setBusy(null);
      }
      return;
    }

    setBusy("device");
    try {
      const result = await disableBrowserPush();
      if (!result.ok) {
        setFeedback({ tone: "error", message: result.message });
        return;
      }
      setFeedback({ tone: "success", message: "Notifikasi dimatikan di perangkat ini." });
      await reload();
    } catch {
      setFeedback({ tone: "error", message: "Koneksi bermasalah. Notifikasi belum bisa dimatikan." });
    } finally {
      setBusy(null);
    }
  };

  const handlePreference = async (
    key: "notifyGmailAutoSaved" | "notifyGmailNeedsReview",
    next: boolean,
  ) => {
    if (!status) return;
    const previous = status.preferences;
    setStatus({ ...status, preferences: { ...previous, [key]: next } });
    setFeedback(null);
    setBusy(key);
    try {
      const response = await apiRequest<{ preferences: NotificationPreferencesDTO }>(
        "/api/notifications/subscriptions",
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ [key]: next }),
        },
      );
      if (!response.ok) {
        setStatus({ ...status, preferences: previous });
        setFeedback({
          tone: "error",
          message: response.data?.error?.message ?? "Preferensi notifikasi belum bisa disimpan.",
        });
        return;
      }
      if (response.data?.preferences) {
        setStatus({ ...status, preferences: response.data.preferences });
      }
    } catch {
      setStatus({ ...status, preferences: previous });
      setFeedback({ tone: "error", message: "Koneksi bermasalah. Preferensi belum tersimpan." });
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async () => {
    setFeedback(null);
    if (!activeHere) {
      setFeedback({
        tone: "warning",
        message: "Nyalakan notifikasi di HP ini dulu sebelum mengirim uji coba.",
      });
      return;
    }
    setBusy("test");
    try {
      const response = await apiRequest<{ sentCount: number; failedCount: number }>(
        "/api/notifications/test",
        { method: "POST" },
      );
      if (!response.ok) {
        setFeedback({
          tone: "error",
          message: response.data?.error?.message ?? "Notifikasi uji coba belum terkirim.",
        });
        return;
      }
      const sent = response.data?.sentCount ?? 0;
      const failed = response.data?.failedCount ?? 0;
      if (sent > 0) {
        setFeedback({
          tone: "success",
          message:
            failed > 0
              ? `Notifikasi uji coba terkirim ke ${sent} perangkat. ${failed} perangkat gagal dan sudah dibersihkan.`
              : "Notifikasi uji coba sudah dikirim ke HP ini.",
        });
        onChanged?.();
      } else {
        setFeedback({
          tone: "error",
          message:
            "Belum ada perangkat aktif yang bisa dikirimi notifikasi. Nyalakan ulang di HP ini lalu coba lagi.",
        });
      }
    } catch {
      setFeedback({ tone: "error", message: "Koneksi bermasalah. Uji coba belum terkirim." });
    } finally {
      setBusy(null);
    }
  };

  const deviceName =
    status?.subscriptions.find((subscription) => subscription.endpoint === browserEndpoint)
      ?.userAgent?.slice(0, 60) ||
    status?.subscriptions[0]?.userAgent?.slice(0, 60) ||
    "Perangkat ini";
  const otherDevices = status ? Math.max(0, status.subscriptions.length - (activeHere ? 1 : 0)) : 0;
  const prefsDisabled = !activeHere || busy !== null;

  return (
    <Sheet
      open={open}
      title="Notifikasi HP"
      description="Kirim kabar ke HP saat slip belanja atau transfer dari Gmail masuk."
      onClose={onClose}
    >
      <div className="space-y-4">
        {loading && !status ? (
          <div className="space-y-3" aria-busy="true" aria-label="Memuat pengaturan notifikasi">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-danger-border bg-danger-bg p-4">
            <p className="text-sm font-medium text-danger">{error}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              onClick={() => void load()}
              isLoading={loading}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Coba lagi
            </Button>
          </div>
        ) : status && support ? (
          <>
            {support.needsInstall ? (
              <div className="flex items-start gap-2 rounded-2xl border border-warning-border bg-warning-bg px-4 py-3 text-sm text-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>
                  <strong>Khusus iPhone atau iPad:</strong> ketuk <strong>Bagikan</strong> di Safari lalu
                  pilih <strong>Tambahkan ke Layar Utama</strong>. Buka Financial Diary dari ikon di
                  Layar Utama untuk menyalakan notifikasi HP.
                </p>
              </div>
            ) : null}

            {!status.enabled ? (
              <div className="flex items-start gap-2 rounded-2xl border border-warning-border bg-warning-bg px-4 py-3 text-sm text-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>Notifikasi HP belum dikonfigurasi di server. Hubungi pengelola aplikasi.</p>
              </div>
            ) : null}

            {support.supported && support.permission === "denied" ? (
              <div className="flex items-start gap-2 rounded-2xl border border-warning-border bg-warning-bg px-4 py-3 text-sm text-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>
                  Izin notifikasi diblokir untuk situs ini. Buka ikon pengaturan situs di browser,
                  izinkan notifikasi, lalu muat ulang halaman.
                </p>
              </div>
            ) : null}

            <div className="divide-y divide-row-divider rounded-2xl border border-card-border">
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">Nyalakan di HP ini</p>
                  <p className="mt-0.5 break-words text-xs text-ink-2">
                    {activeHere
                      ? `${deviceName} (Aktif)`
                      : support.needsInstall
                        ? "Pasang ke Layar Utama dulu"
                        : support.permission === "denied"
                          ? "Izin notifikasi diblokir"
                          : "Belum aktif di perangkat ini"}
                    {otherDevices > 0 ? ` · ${otherDevices} perangkat lain aktif` : ""}
                  </p>
                </div>
                <Switch
                  checked={activeHere}
                  onChange={(next) => void handleToggleDevice(next)}
                  disabled={busy !== null || support.needsInstall || !support.supported || !status.enabled}
                  label="Nyalakan notifikasi di HP ini"
                />
              </div>

              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">Slip tercatat otomatis</p>
                  <p className="mt-0.5 text-xs text-ink-2">Kabar singkat nominal dan nama toko.</p>
                </div>
                <Switch
                  checked={status.preferences.notifyGmailAutoSaved}
                  onChange={(next) => void handlePreference("notifyGmailAutoSaved", next)}
                  disabled={prefsDisabled}
                  label="Kabar slip tercatat otomatis"
                />
              </div>

              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">Slip perlu dicek</p>
                  <p className="mt-0.5 text-xs text-ink-2">
                    Kabar saat dompet belum pasti atau mirip catatan lain.
                  </p>
                </div>
                <Switch
                  checked={status.preferences.notifyGmailNeedsReview}
                  onChange={(next) => void handlePreference("notifyGmailNeedsReview", next)}
                  disabled={prefsDisabled}
                  label="Kabar slip perlu dicek"
                />
              </div>
            </div>

            {!activeHere ? (
              <p className="text-xs text-ink-3">
                Pilihan di atas bisa diatur setelah notifikasi aktif di HP ini.
              </p>
            ) : null}

            {feedback ? <FeedbackBox feedback={feedback} /> : null}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                variant="secondary"
                onClick={() => void handleTest()}
                isLoading={busy === "test"}
                loadingLabel="Mengirim"
                disabled={busy !== null && busy !== "test"}
              >
                <BellRing className="h-4 w-4" aria-hidden="true" />
                Kirim Uji Coba
              </Button>
              {onOpenGmail ? (
                <Button
                  onClick={() => {
                    onClose();
                    onOpenGmail();
                  }}
                  disabled={busy !== null}
                >
                  Atur Gmail
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </Sheet>
  );
}
