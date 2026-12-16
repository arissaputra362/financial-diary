"use client";

import { useCallback, useEffect, useState } from "react";
import { MailCheck, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FeedbackBox, type FeedbackMessage } from "@/components/ui/FeedbackBox";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type {
  GmailConnectionDTO,
  GmailIntegrationDTO,
  GmailSyncResultDTO,
  GmailWalletRuleDTO,
  WalletDTO,
} from "@/types/api";

const MAX_CONNECTIONS = 3;

function statusMeta(connection: GmailConnectionDTO): { label: string; tone: string; detail: string } {
  const lastSynced = connection.lastSyncedAt
    ? `Terakhir cek ${new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(connection.lastSyncedAt))}`
    : "Belum pernah sinkron";
  if (connection.status === "REAUTH_REQUIRED") {
    return {
      label: "Perlu disambung ulang",
      tone: "bg-danger-bg text-danger",
      detail: "Izin Gmail sudah berakhir. Hubungkan ulang akun ini.",
    };
  }
  if (connection.status === "PAUSED") {
    return {
      label: "Dijeda",
      tone: "bg-warning-bg text-warning",
      detail: "Sinkronisasi otomatis berhenti sampai dilanjutkan.",
    };
  }
  return {
    label: "Aktif",
    tone: "bg-mint text-green",
    detail: `${connection.autoSaveEnabled ? "Catat otomatis aktif" : "Selalu konfirmasi dulu"} · ${lastSynced}`,
  };
}

function syncFeedback(result: GmailSyncResultDTO): FeedbackMessage {
  if (result.processed === 0) {
    return {
      tone: "success",
      message: "Tidak ada email baru yang perlu diproses dalam 24 jam terakhir.",
    };
  }
  const parts = [
    result.autoSaved > 0 ? `${result.autoSaved} tercatat otomatis` : null,
    result.needsReview > 0 ? `${result.needsReview} perlu dicek` : null,
    result.skipped > 0 ? `${result.skipped} dilewati` : null,
    result.failed > 0 ? `${result.failed} gagal` : null,
  ].filter((part): part is string => Boolean(part));
  return {
    tone: result.failed > 0 ? "warning" : "success",
    message: `Sinkron selesai: ${parts.join(", ")}.`,
  };
}

export function GmailSyncSheet({
  open,
  onClose,
  onOpenNotifications,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  onOpenNotifications?: () => void;
  onChanged?: () => void;
}) {
  const [integration, setIntegration] = useState<GmailIntegrationDTO | null>(null);
  const [wallets, setWallets] = useState<WalletDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);
  const [disconnectConfirm, setDisconnectConfirm] = useState<string | null>(null);
  const [ruleFormOpen, setRuleFormOpen] = useState(false);
  const [ruleInstitution, setRuleInstitution] = useState("");
  const [ruleLast4, setRuleLast4] = useState("");
  const [ruleWalletId, setRuleWalletId] = useState("");
  const [ruleError, setRuleError] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    const [gmailResponse, walletResponse] = await Promise.all([
      apiRequest<GmailIntegrationDTO>("/api/integrations/gmail"),
      apiRequest<{ wallets: WalletDTO[] }>("/api/wallets?view=active"),
    ]);
    if (!gmailResponse.ok || !walletResponse.ok) {
      throw new Error(
        gmailResponse.data?.error?.message ??
          walletResponse.data?.error?.message ??
          "Pengaturan Gmail belum bisa dimuat.",
      );
    }
    return {
      integration: {
        connections: gmailResponse.data?.connections ?? [],
        walletRules: gmailResponse.data?.walletRules ?? [],
        pendingReviewCount: gmailResponse.data?.pendingReviewCount ?? 0,
      },
      wallets: (walletResponse.data?.wallets ?? []).filter((wallet) => wallet.archivedAt === null),
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchAll();
      setIntegration(result.integration);
      setWallets(result.wallets);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Pengaturan Gmail belum bisa dimuat.");
    } finally {
      setLoading(false);
    }
  }, [fetchAll]);

  const refresh = useCallback(async () => {
    try {
      const result = await fetchAll();
      setIntegration(result.integration);
      setWallets(result.wallets);
      onChanged?.();
    } catch {
      /* Keep the last loaded state; the next explicit retry reloads. */
    }
  }, [fetchAll, onChanged]);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFeedback(null);
    setDisconnectConfirm(null);
    setRuleFormOpen(false);
    setRuleError(null);
    void load();
  }, [open, load]);

  const activeConnections = integration?.connections ?? [];
  const limitReached = activeConnections.length >= MAX_CONNECTIONS;

  const patchConnection = async (
    connectionId: string,
    patch: Record<string, unknown>,
    busyKey: string,
    successMessage?: string,
  ) => {
    setBusy(busyKey);
    setFeedback(null);
    try {
      const response = await apiRequest<{ connection: GmailConnectionDTO }>(
        `/api/integrations/gmail/connections/${connectionId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(patch),
        },
      );
      if (!response.ok) {
        setFeedback({
          tone: "error",
          message: response.data?.error?.message ?? "Pengaturan akun Gmail belum tersimpan.",
        });
        return;
      }
      if (response.data?.connection) {
        const updated = response.data.connection;
        setIntegration((current) =>
          current
            ? {
                ...current,
                connections: current.connections.map((item) =>
                  item.id === updated.id ? updated : item,
                ),
              }
            : current,
        );
      }
      if (successMessage) setFeedback({ tone: "success", message: successMessage });
      onChanged?.();
    } catch {
      setFeedback({ tone: "error", message: "Koneksi bermasalah. Pengaturan belum tersimpan." });
    } finally {
      setBusy(null);
    }
  };

  const handleSync = async (connectionId: string) => {
    setBusy(`sync-${connectionId}`);
    setFeedback(null);
    try {
      const response = await apiRequest<GmailSyncResultDTO>("/api/integrations/gmail/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ connectionId }),
      });
      if (!response.ok) {
        setFeedback({
          tone: "error",
          message: response.data?.error?.message ?? "Sinkronisasi Gmail belum berhasil.",
        });
        return;
      }
      setFeedback(
        syncFeedback({
          processed: response.data?.processed ?? 0,
          autoSaved: response.data?.autoSaved ?? 0,
          needsReview: response.data?.needsReview ?? 0,
          skipped: response.data?.skipped ?? 0,
          failed: response.data?.failed ?? 0,
        }),
      );
      await refresh();
    } catch {
      setFeedback({ tone: "error", message: "Koneksi bermasalah. Sinkronisasi belum berhasil." });
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnect = async (connectionId: string) => {
    setBusy(`disconnect-${connectionId}`);
    setFeedback(null);
    try {
      const response = await apiRequest(`/api/integrations/gmail/connections/${connectionId}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        setFeedback({
          tone: "error",
          message: response.data?.error?.message ?? "Akun Gmail belum bisa diputuskan.",
        });
        return;
      }
      setDisconnectConfirm(null);
      setIntegration((current) =>
        current
          ? {
              ...current,
              connections: current.connections.filter((item) => item.id !== connectionId),
            }
          : current,
      );
      setFeedback({ tone: "success", message: "Akun Gmail diputuskan. Transaksi lama tetap aman." });
      await refresh();
    } catch {
      setFeedback({ tone: "error", message: "Koneksi bermasalah. Akun Gmail belum diputuskan." });
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteRule = async (rule: GmailWalletRuleDTO) => {
    setBusy(`rule-${rule.id}`);
    setFeedback(null);
    try {
      const response = await apiRequest(`/api/integrations/gmail/wallet-rules/${rule.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        setFeedback({
          tone: "error",
          message: response.data?.error?.message ?? "Aturan dompet belum bisa dihapus.",
        });
        return;
      }
      setIntegration((current) =>
        current
          ? { ...current, walletRules: current.walletRules.filter((item) => item.id !== rule.id) }
          : current,
      );
      setFeedback({ tone: "success", message: "Aturan dompet dihapus." });
      onChanged?.();
    } catch {
      setFeedback({ tone: "error", message: "Koneksi bermasalah. Aturan belum bisa dihapus." });
    } finally {
      setBusy(null);
    }
  };

  const submitRule = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRuleError(null);
    const institution = ruleInstitution.trim();
    const last4 = ruleLast4.trim();
    if (!institution) {
      setRuleError("Nama bank atau dompet digital wajib diisi.");
      return;
    }
    if (last4 && !/^\d{4}$/.test(last4)) {
      setRuleError("Gunakan 4 digit terakhir rekening atau kartu.");
      return;
    }
    if (!ruleWalletId) {
      setRuleError("Pilih dompet tujuan.");
      return;
    }
    setBusy("rule-create");
    try {
      const response = await apiRequest<{ rule: GmailWalletRuleDTO }>(
        "/api/integrations/gmail/wallet-rules",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            institutionKey: institution,
            ...(last4 ? { accountLast4: last4 } : {}),
            targetWalletId: ruleWalletId,
          }),
        },
      );
      if (!response.ok) {
        setRuleError(
          response.data?.error?.message ??
            response.data?.error?.fieldErrors?.institutionKey?.[0] ??
            "Aturan dompet belum bisa disimpan.",
        );
        return;
      }
      setRuleInstitution("");
      setRuleLast4("");
      setRuleWalletId("");
      setRuleFormOpen(false);
      setFeedback({ tone: "success", message: "Aturan dompet disimpan." });
      await refresh();
    } catch {
      setRuleError("Koneksi bermasalah. Aturan belum tersimpan.");
    } finally {
      setBusy(null);
    }
  };

  const walletOptions = wallets.map((wallet) => ({
    value: wallet.id,
    label: `${wallet.name} (${wallet.scope === "SHARING" ? "Bersama" : "Pribadi"})`,
  }));
  const fallbackWalletOptions = [
    { value: "", label: "Tidak pakai dompet cadangan" },
    ...walletOptions,
  ];

  return (
    <Sheet
      open={open}
      title={`Sinkronisasi Gmail (${activeConnections.length}/${MAX_CONNECTIONS})`}
      description="Hanya membaca email bukti transaksi bank atau dompet digital."
      onClose={onClose}
    >
      <div className="space-y-4">
        {loading && !integration ? (
          <div className="space-y-3" aria-busy="true" aria-label="Memuat akun Gmail">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : error && !integration ? (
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
        ) : integration ? (
          <>
            {activeConnections.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-input-border px-4 py-5 text-center">
                <MailCheck className="mx-auto h-6 w-6 text-green" aria-hidden="true" />
                <p className="mt-2 text-sm font-semibold text-ink">
                  Belum ada akun Gmail terhubung
                </p>
                <p className="mt-1 text-xs text-ink-2">
                  Sambungkan hingga 3 akun Gmail agar slip transfer dan belanja tercatat otomatis.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {activeConnections.map((connection) => {
                  const meta = statusMeta(connection);
                  const connectionBusy =
                    busy === `connection-${connection.id}` ||
                    busy === `sync-${connection.id}` ||
                    busy === `disconnect-${connection.id}`;
                  const confirming = disconnectConfirm === connection.id;
                  return (
                    <div
                      key={connection.id}
                      className="rounded-2xl border border-card-border bg-card p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="break-all text-sm font-semibold text-ink">
                            {connection.gmailEmail}
                          </p>
                          <p className="mt-1 text-xs text-ink-2">{meta.detail}</p>
                        </div>
                        <span
                          className={cn(
                            "inline-flex min-h-7 shrink-0 items-center rounded-full px-2.5 text-[11px] font-semibold",
                            meta.tone,
                          )}
                        >
                          {meta.label}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2">
                        {connection.status === "REAUTH_REQUIRED" ? (
                          <Button
                            size="sm"
                            onClick={() => {
                              // Full-page navigation is required for the server OAuth 302 to Google.
                              // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                              window.location.assign("/api/integrations/gmail/connect");
                            }}
                          >
                            Hubungkan ulang
                          </Button>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void handleSync(connection.id)}
                              isLoading={busy === `sync-${connection.id}`}
                              loadingLabel="Menyinkronkan"
                              disabled={connectionBusy && busy !== `sync-${connection.id}`}
                            >
                              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                              Sinkronkan
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                void patchConnection(
                                  connection.id,
                                  { status: connection.status === "PAUSED" ? "ACTIVE" : "PAUSED" },
                                  `connection-${connection.id}`,
                                  connection.status === "PAUSED"
                                    ? "Sinkronisasi Gmail dilanjutkan."
                                    : "Sinkronisasi Gmail dijeda.",
                                )
                              }
                              disabled={connectionBusy}
                            >
                              {connection.status === "PAUSED" ? "Lanjutkan" : "Jeda"}
                            </Button>
                          </>
                        )}
                        {!confirming ? (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => setDisconnectConfirm(connection.id)}
                            disabled={connectionBusy}
                          >
                            Putuskan
                          </Button>
                        ) : null}
                      </div>

                      {confirming ? (
                        <div className="mt-3 rounded-2xl border border-danger-border bg-danger-bg px-3.5 py-3">
                          <p className="text-xs font-medium text-danger">
                            Putuskan akun Gmail ini? Transaksi yang sudah tercatat tetap aman.
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setDisconnectConfirm(null)}
                              disabled={busy === `disconnect-${connection.id}`}
                            >
                              Batal
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => void handleDisconnect(connection.id)}
                              isLoading={busy === `disconnect-${connection.id}`}
                              loadingLabel="Memutuskan"
                            >
                              Putuskan akun
                            </Button>
                          </div>
                        </div>
                      ) : null}

                      {connection.status !== "REAUTH_REQUIRED" ? (
                        <div className="mt-3 space-y-3 border-t border-row-divider pt-3">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-ink">Catat otomatis jika yakin</p>
                              <p className="mt-0.5 text-[11px] text-ink-3">
                                Slip meragukan tetap masuk antrean konfirmasi.
                              </p>
                            </div>
                            <Switch
                              checked={connection.autoSaveEnabled}
                              disabled={connectionBusy}
                              label={`Catat otomatis untuk ${connection.gmailEmail}`}
                              onChange={(next) =>
                                void patchConnection(
                                  connection.id,
                                  { autoSaveEnabled: next },
                                  `connection-${connection.id}`,
                                )
                              }
                            />
                          </div>

                          <Select
                            id={`fallback-${connection.id}`}
                            label="Dompet cadangan (opsional)"
                            value={connection.fallbackWalletId ?? ""}
                            disabled={connectionBusy}
                            options={fallbackWalletOptions}
                            onChange={(event) => {
                              const value = event.target.value || null;
                              void patchConnection(
                                connection.id,
                                {
                                  fallbackWalletId: value,
                                  ...(value === null ? { useFallbackWallet: false } : {}),
                                },
                                `connection-${connection.id}`,
                              );
                            }}
                          />

                          <div className="flex items-center justify-between gap-3">
                            <p className="min-w-0 text-xs text-ink-2">
                              Pakai dompet cadangan bila bank tidak dikenali
                            </p>
                            <Switch
                              checked={connection.useFallbackWallet}
                              disabled={connectionBusy || !connection.fallbackWalletId}
                              label={`Pakai dompet cadangan untuk ${connection.gmailEmail}`}
                              onChange={(next) =>
                                void patchConnection(
                                  connection.id,
                                  { useFallbackWallet: next },
                                  `connection-${connection.id}`,
                                )
                              }
                            />
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}

            {integration.pendingReviewCount > 0 ? (
              <p className="rounded-2xl bg-warning-bg px-3.5 py-3 text-xs font-medium text-warning">
                {integration.pendingReviewCount} slip Gmail menunggu konfirmasi di halaman Aktivitas.
              </p>
            ) : null}

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-ink-2">
                  Aturan Bank ke Dompet
                </h3>
                {!ruleFormOpen ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRuleFormOpen(true);
                      setRuleError(null);
                    }}
                    className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-xs font-semibold text-green hover:bg-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Tambah aturan
                  </button>
                ) : null}
              </div>

              {ruleFormOpen ? (
                <form
                  onSubmit={(event) => void submitRule(event)}
                  className="mb-3 space-y-3 rounded-2xl border border-card-border bg-surface-subtle p-3.5"
                >
                  <Input
                    id="gmail-rule-institution"
                    label="Bank atau dompet digital"
                    value={ruleInstitution}
                    onChange={(event) => setRuleInstitution(event.target.value)}
                    placeholder="Contoh: BCA atau Bank Jago"
                    maxLength={80}
                  />
                  <Input
                    id="gmail-rule-last4"
                    label="4 digit terakhir rekening (opsional)"
                    value={ruleLast4}
                    onChange={(event) =>
                      setRuleLast4(event.target.value.replace(/\D/g, "").slice(0, 4))
                    }
                    inputMode="numeric"
                    placeholder="Contoh: 8821"
                    helperText="Jangan tulis nomor rekening atau kartu lengkap."
                  />
                  <Select
                    id="gmail-rule-wallet"
                    label="Dompet tujuan"
                    value={ruleWalletId}
                    onChange={(event) => setRuleWalletId(event.target.value)}
                    placeholder="Pilih dompet"
                    options={walletOptions}
                  />
                  {ruleError ? (
                    <p role="alert" className="text-xs text-danger">
                      {ruleError}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      size="sm"
                      isLoading={busy === "rule-create"}
                      loadingLabel="Menyimpan"
                    >
                      Simpan Aturan
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setRuleFormOpen(false);
                        setRuleError(null);
                      }}
                      disabled={busy === "rule-create"}
                    >
                      Batal
                    </Button>
                  </div>
                </form>
              ) : null}

              {integration.walletRules.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-input-border px-3.5 py-3 text-xs text-ink-2">
                  Belum ada aturan bank. Dompet dicocokkan otomatis bila hanya ada satu yang cocok.
                </p>
              ) : (
                <div className="divide-y divide-row-divider rounded-2xl border border-card-border">
                  {integration.walletRules.map((rule) => (
                    <div
                      key={rule.id}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">
                          {rule.institutionKey.toUpperCase()}
                          {rule.accountLast4 ? ` (*${rule.accountLast4})` : ""}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-ink-2">
                          {rule.targetWallet?.name ?? "Dompet tidak tersedia"}
                          {rule.senderDomain ? ` · ${rule.senderDomain}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRule(rule)}
                        disabled={busy === `rule-${rule.id}`}
                        aria-label={`Hapus aturan ${rule.institutionKey}${rule.accountLast4 ? ` ${rule.accountLast4}` : ""}`}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-danger-bg hover:text-danger disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {feedback ? <FeedbackBox feedback={feedback} /> : null}

            {limitReached ? (
              <p className="text-xs text-ink-3">
                Batas 3 akun Gmail tercapai. Putuskan salah satu akun untuk menambah yang baru.
              </p>
            ) : null}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                onClick={() => {
                  // Full-page navigation is required for the server OAuth 302 to Google.
                  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                  window.location.assign("/api/integrations/gmail/connect");
                }}
                disabled={limitReached || busy !== null}
              >
                <MailCheck className="h-4 w-4" aria-hidden="true" />
                Hubungkan Gmail
              </Button>
              {onOpenNotifications ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    onClose();
                    onOpenNotifications();
                  }}
                  disabled={busy !== null}
                >
                  Lihat Notifikasi
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </Sheet>
  );
}
