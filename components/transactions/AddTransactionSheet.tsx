"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { ChevronRight, PenLine, Scale, Settings2, Sparkles, X, Zap } from "lucide-react";
import { MotionSheet } from "@/components/ui/MotionSheet";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { apiRequest, idempotencyHeaders } from "@/lib/api-client";
import { formatIDR } from "@/lib/format";
import type { QuickTemplateDTO, TransactionDTO, TransactionType } from "@/types/api";
import { CategoryIcon } from "./categories";
import { ManualEntryForm } from "./ManualEntryForm";
import { QuickTemplateManageSheet } from "./QuickTemplateManageSheet";
import { UndoToast } from "./UndoToast";

const ReceiptScanner = dynamic(
  () => import("./ReceiptScanner").then((module) => module.ReceiptScanner),
  {
    ssr: false,
    loading: () => <p className="py-8 text-center text-sm text-ink-3">Menyiapkan pemindai struk...</p>,
  },
);

export interface AddTransactionSheetProps {
  open: boolean;
  initialMode?: "manual" | "scan";
  initialType?: TransactionType;
  onClose: () => void;
  onCreated: (rows: TransactionDTO[]) => void;
  onReverted?: () => void;
}

const MODE_OPTIONS = [
  { value: "manual" as const, label: "Isi manual", icon: PenLine },
  { value: "scan" as const, label: "Scan struk", icon: Sparkles },
];

/**
 * Add flow (design 03 §1). Opsi B puts Catat 1-ketuk favorites at the very top
 * of the create sheet so one tap saves today's transaction; manual and scan
 * stay behind the existing segmented control.
 */
export function AddTransactionSheet({ open, initialMode = "manual", initialType = "MONEY_OUT", onClose, onCreated, onReverted }: AddTransactionSheetProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"manual" | "scan">(initialMode);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState<QuickTemplateDTO[]>([]);
  const [templatesLoaded, setTemplatesLoaded] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ transactionId: string; label: string } | null>(null);

  const loadTemplates = useCallback(async () => {
    try {
      const response = await apiRequest<{ templates: QuickTemplateDTO[] }>("/api/templates");
      if (response.ok && response.data) setTemplates(response.data.templates);
    } catch {
      /* Favorites are an accelerator; manual entry stays available on failure. */
    } finally {
      setTemplatesLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void Promise.resolve().then(loadTemplates);
  }, [open, loadTemplates]);

  const close = useCallback(() => {
    setTab("manual");
    setDirty(false);
    setBusy(false);
    setRecordingId(null);
    setFavoriteError(null);
    onClose();
  }, [onClose]);

  const handleCreated = (rows: TransactionDTO[]) => {
    onCreated(rows);
    close();
  };

  const recordTemplate = async (template: QuickTemplateDTO) => {
    if (recordingId) return;
    setRecordingId(template.id);
    setFavoriteError(null);
    try {
      const response = await apiRequest<{ transaction: TransactionDTO }>(
        `/api/templates/${template.id}/record`,
        { method: "POST", headers: idempotencyHeaders() },
      );
      if (!response.ok || !response.data?.transaction) {
        setFavoriteError(
          response.data?.error?.message ?? "Transaksi belum tersimpan. Coba lagi.",
        );
        return;
      }
      const created = response.data.transaction;
      handleCreated([created]);
      setUndo({ transactionId: created.id, label: template.label });
    } catch {
      setFavoriteError("Transaksi belum tersimpan. Periksa koneksimu.");
    } finally {
      setRecordingId(null);
    }
  };

  const undoRecord = async () => {
    if (!undo) return;
    const target = undo;
    setUndo(null);
    try {
      const response = await apiRequest(`/api/transactions/${target.transactionId}/trash`, {
        method: "POST",
      });
      if (response.ok) onReverted?.();
    } catch {
      /* The transaction stays saved; the user can remove it from the list. */
    }
  };

  return (
    <>
      <MotionSheet
        open={open}
        onClose={close}
        dirty={dirty}
        busy={busy}
        ariaLabelledBy="add-transaction-title"
        zIndexClassName="z-[60]"
        panelClassName="max-w-[40rem] p-4 sm:p-6"
      >
        {({ requestClose }) => (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="add-transaction-title" className="text-lg font-semibold tracking-tight text-ink">
                  Tambah transaksi
                </h2>
                <p className="mt-1 text-xs text-ink-3">Isi yang utama dulu. Detail lain bisa menyusul.</p>
              </div>
              <button
                type="button"
                onClick={requestClose}
                aria-label="Tutup"
                className="flex h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <section aria-labelledby="quick-templates-title" className="mt-4 rounded-2xl border border-card-border bg-surface-subtle p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 id="quick-templates-title" className="flex items-center gap-1.5 text-xs font-bold text-ink">
                  <Zap className="h-3.5 w-3.5 text-green" aria-hidden="true" />
                  Catat 1-ketuk
                  <span className="font-medium text-ink-3">Favorit</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setManageOpen(true)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-xs font-semibold text-green hover:text-green-hover"
                >
                  <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Atur
                </button>
              </div>

              {favoriteError ? (
                <p role="alert" className="mt-1 rounded-xl bg-danger-bg px-3 py-2 text-xs text-danger">
                  {favoriteError}
                </p>
              ) : null}

              {!templatesLoaded ? (
                <p className="mt-1 text-xs text-ink-3">Memuat favorit...</p>
              ) : templates.length === 0 ? (
                <p className="mt-1 text-xs text-ink-3">
                  Belum ada favorit. Ketuk Atur untuk menyimpan pengeluaran yang sering dicatat.
                </p>
              ) : (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {templates.map((template) => (
                    <button
                      key={template.id}
                      type="button"
                      disabled={recordingId !== null}
                      onClick={() => void recordTemplate(template)}
                      className="flex min-h-14 min-w-0 items-center gap-2 rounded-xl border border-card-border bg-card px-2.5 py-2 text-left transition-colors hover:border-success-border hover:bg-mint disabled:opacity-60"
                    >
                      <CategoryIcon category={template.category} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold text-ink">
                          {recordingId === template.id ? "Menyimpan..." : template.label}
                        </span>
                        <span className="block truncate text-[11px] font-semibold tabular-nums text-ink-2">
                          {formatIDR(template.amountMinor)}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <button
              type="button"
              onClick={() => {
                close();
                router.push("/wallet/adjust");
              }}
              className="mt-3 flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border border-success-border bg-mint px-4 py-3 text-left text-green transition-colors hover:bg-success-bg"
            >
              <span className="flex min-w-0 items-center gap-3">
                <Scale className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-sm font-bold">Mau samakan saldo beberapa dompet?</span>
                  <span className="mt-0.5 block text-xs text-ink-2">
                    Gunakan Sesuaikan saldo agar selisih dihitung otomatis.
                  </span>
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>

            <SegmentedControl
              label="Cara mengisi transaksi"
              value={tab}
              options={MODE_OPTIONS}
              onChange={(next) => {
                setTab(next);
                setDirty(false);
              }}
              className="mt-4 w-full"
            />

            <div className="mt-5">
              {tab === "manual" ? (
                <ManualEntryForm
                  onCreated={handleCreated}
                  initialType={initialType}
                  onCancel={close}
                  onSwitchToScan={() => setTab("scan")}
                  onDirtyChange={setDirty}
                  onBusyChange={setBusy}
                  templateCount={templates.length}
                  onFavoriteSaved={() => void loadTemplates()}
                />
              ) : (
                <ReceiptScanner
                  onCreated={handleCreated}
                  onCancel={close}
                  onSwitchToManual={() => setTab("manual")}
                />
              )}
            </div>
          </>
        )}
      </MotionSheet>

      <QuickTemplateManageSheet
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        templates={templates}
        onChanged={setTemplates}
      />

      {undo ? (
        <UndoToast
          message={`${undo.label} tercatat`}
          undoLabel="Batalkan"
          onUndo={() => void undoRecord()}
          onExpire={() => setUndo(null)}
          onDismiss={() => setUndo(null)}
        />
      ) : null}
    </>
  );
}
