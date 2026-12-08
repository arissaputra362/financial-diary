"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  FileWarning,
  Lock,
  ScanText,
  ShieldCheck,
  Upload,
  Wallet as WalletIcon,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ScopePill } from "@/components/wallets/scope";
import { formatDateTimeLabel } from "@/lib/dates";
import { formatIDR } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { WalletDTO } from "@/types/api";
import {
  formatImportBatchStatus,
  type ImportErrorCopy,
} from "./import-review-helpers";

export interface DuplicateImportBatchMeta {
  id: string;
  status: string;
  createdAt: string;
  wallet: {
    id: string;
    name: string;
    scope: "PERSONAL" | "SHARING";
  } | null;
}

export interface UploadRecoveryState {
  code?: string;
  copy: ImportErrorCopy;
  existingBatch?: DuplicateImportBatchMeta | null;
}

export interface ImportUploadViewProps {
  selectedWallet: WalletDTO | null;
  activeWalletCount: number;
  isRecentWallet: boolean;
  pendingFile: File | null;
  recovery: UploadRecoveryState | null;
  walletError: string | null;
  openingDuplicate: boolean;
  onOpenWalletPicker: () => void;
  onSubmitFile: (file: File, pdfPassword?: string) => void;
  onResetFile: () => void;
  onOpenExistingBatch: (batchId: string) => void;
}

export function ImportUploadView({
  selectedWallet,
  activeWalletCount,
  isRecentWallet,
  pendingFile,
  recovery,
  walletError,
  openingDuplicate,
  onOpenWalletPicker,
  onSubmitFile,
  onResetFile,
  onOpenExistingBatch,
}: ImportUploadViewProps) {
  const [dragActive, setDragActive] = useState(false);
  const [pdfPassword, setPdfPassword] = useState("");
  const [passwordInputError, setPasswordInputError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handlePickedFile = (file?: File | null) => {
    if (!file) return;
    setPdfPassword("");
    setPasswordInputError(null);
    onSubmitFile(file);
  };

  const handleReset = () => {
    setPdfPassword("");
    setPasswordInputError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    onResetFile();
  };

  const handlePasswordSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pendingFile) return;
    if (!pdfPassword.trim()) {
      setPasswordInputError("Masukkan kata sandi buka PDF terlebih dahulu.");
      return;
    }
    const secret = pdfPassword;
    setPdfPassword("");
    setPasswordInputError(null);
    onSubmitFile(pendingFile, secret);
  };

  const showPasswordPrompt = recovery?.copy.kind === "password" && pendingFile !== null;
  const showDuplicateCard = recovery?.copy.kind === "duplicate";
  const showOcrCard = recovery?.copy.kind === "needs_ocr";
  const showGenericError = recovery !== null && !showPasswordPrompt && !showDuplicateCard && !showOcrCard;

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <p className="text-xs leading-relaxed text-ink-2">
        Unggah berkas mutasi jadi draft sebelum masuk buku kas.
      </p>

      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-ink-2">
            Dompet tujuan <span className="text-danger" aria-hidden="true">*</span>
          </span>
          <span className="text-[11px] font-medium text-ink-3">
            {activeWalletCount} dompet aktif
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenWalletPicker}
          aria-haspopup="dialog"
          className={cn(
            "mt-1.5 flex min-h-12 w-full items-center justify-between gap-2 rounded-2xl border bg-card px-3.5 py-2 text-left transition-colors hover:bg-surface-subtle",
            walletError ? "border-danger" : "border-input-border",
          )}
        >
          {selectedWallet ? (
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <ScopePill scope={selectedWallet.scope} className="shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[15px] font-semibold text-ink">
                    {selectedWallet.name}
                  </span>
                  {isRecentWallet ? (
                    <span className="shrink-0 rounded-full bg-mint px-2 py-0.5 text-[10px] font-semibold text-green">
                      Terakhir
                    </span>
                  ) : null}
                </span>
                <span className="block truncate text-xs tabular-nums text-ink-3">
                  Saldo {formatIDR(selectedWallet.balanceMinor)}
                </span>
              </span>
            </span>
          ) : (
            <span className="flex items-center gap-2 text-ink-2">
              <WalletIcon className="h-4 w-4" aria-hidden="true" />
              <span className="text-sm">Pilih dompet tujuan</span>
            </span>
          )}
          <span className="shrink-0 text-xs font-semibold text-green">
            {selectedWallet ? "Ganti" : "Pilih"}
          </span>
        </button>

        <p className="mt-1.5 text-[11px] text-ink-3">
          Ketuk Ganti untuk mencari dari {activeWalletCount} dompet atau membuat dompet baru.
        </p>

        {walletError ? (
          <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
            {walletError}
          </p>
        ) : null}
      </div>

      {showPasswordPrompt ? (
        <form
          onSubmit={handlePasswordSubmit}
          noValidate
          className="space-y-3.5 rounded-2xl border border-card-border bg-card p-4"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-danger-bg text-danger">
              <Lock className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold text-ink">{recovery.copy.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-2">
                {recovery.copy.message}
              </p>
              <p className="mt-1 truncate text-[11px] font-medium text-ink-3">
                Berkas: {pendingFile.name}
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="import-pdf-password" className="block text-xs font-semibold text-ink-2">
              Kata sandi buka PDF
            </label>
            <input
              id="import-pdf-password"
              type="password"
              autoComplete="off"
              value={pdfPassword}
              onChange={(event) => {
                setPdfPassword(event.target.value);
                if (passwordInputError) setPasswordInputError(null);
              }}
              placeholder="Contoh: tanggal lahir atau kode e-Statement"
              className={cn(
                "mt-1.5 min-h-11 w-full rounded-xl border bg-surface-subtle px-3 text-sm text-ink placeholder:text-placeholder",
                passwordInputError ? "border-danger" : "border-input-border",
              )}
            />
            {passwordInputError ? (
              <p role="alert" className="mt-1.5 text-xs text-danger">
                {passwordInputError}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" size="md" className="w-full sm:w-auto">
              Buka & proses berkas
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={handleReset}
              className="w-full sm:w-auto"
            >
              Pilih berkas lain
            </Button>
          </div>
        </form>
      ) : showDuplicateCard ? (
        <div
          role="alert"
          className="space-y-3 rounded-2xl border border-warning-border bg-warning-bg p-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <h3 className="text-sm font-bold text-warning">{recovery.copy.title}</h3>
              <p className="text-xs leading-relaxed text-ink">{recovery.copy.message}</p>
              {recovery.existingBatch ? (
                <p className="text-xs text-ink-2">
                  Batch sebelumnya:{" "}
                  <span className="font-semibold text-ink">
                    {recovery.existingBatch.wallet?.name ?? "Dompet keluarga"}
                  </span>{" "}
                  ({formatImportBatchStatus(recovery.existingBatch.status)}) pada{" "}
                  {formatDateTimeLabel(recovery.existingBatch.createdAt)}.
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            {recovery.existingBatch ? (
              <Button
                type="button"
                size="md"
                isLoading={openingDuplicate}
                loadingLabel="Membuka batch"
                onClick={() => onOpenExistingBatch(recovery.existingBatch!.id)}
                className="w-full sm:w-auto"
              >
                Buka batch sebelumnya
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={handleReset}
              className="w-full sm:w-auto"
            >
              Pilih berkas lain
            </Button>
          </div>
        </div>
      ) : showOcrCard ? (
        <div
          role="alert"
          className="space-y-3 rounded-2xl border border-warning-border bg-warning-bg p-4"
        >
          <div className="flex items-start gap-3">
            <ScanText className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="text-sm font-bold text-warning">{recovery.copy.title}</h3>
              <p className="text-xs leading-relaxed text-ink">{recovery.copy.message}</p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={handleReset}
            className="w-full sm:w-auto"
          >
            Pilih berkas lain
          </Button>
        </div>
      ) : (
        <>
          {showGenericError ? (
            <div
              role="alert"
              className="space-y-3 rounded-2xl border border-danger-border bg-danger-bg p-4"
            >
              <div className="flex items-start gap-3">
                <FileWarning className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-sm font-bold text-danger">{recovery.copy.title}</h3>
                  <p className="text-xs leading-relaxed text-ink">{recovery.copy.message}</p>
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={handleReset}
                className="w-full sm:w-auto"
              >
                Pilih berkas lain
              </Button>
            </div>
          ) : null}

          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragActive(false);
              handlePickedFile(event.dataTransfer.files?.[0]);
            }}
            className={cn(
              "rounded-2xl border-2 border-dashed p-6 text-center transition-colors",
              dragActive
                ? "border-brand-green bg-mint"
                : "border-input-border bg-surface-subtle",
            )}
          >
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-mint text-green">
              <Upload className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="mt-3 text-[15px] font-semibold text-ink">Unggah berkas mutasi</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-2">
              CSV, XLSX, atau PDF teks · maks. 10 MB, 5.000 baris / 25 halaman, IDR
            </p>
            <div className="mt-4">
              <Button
                type="button"
                size="md"
                onClick={() => {
                  if (fileInputRef.current) fileInputRef.current.value = "";
                  fileInputRef.current?.click();
                }}
                className="w-full sm:w-auto"
              >
                Pilih berkas
              </Button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xlsm,.pdf"
              className="sr-only"
              aria-label="Pilih berkas mutasi"
              onChange={(event) => handlePickedFile(event.target.files?.[0])}
            />
          </div>
        </>
      )}

      <div className="flex items-start gap-2 border-t border-row-divider pt-3.5 text-xs">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-green" aria-hidden="true" />
        <p className="leading-relaxed text-ink-3">
          PDF tanpa kata sandi buka dibaca otomatis. Berkas sementara dihapus setelah 30 hari.
        </p>
      </div>
    </div>
  );
}
