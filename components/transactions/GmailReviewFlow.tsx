"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { apiRequest } from "@/lib/api-client";
import { formatIDR } from "@/lib/format";
import type { GmailSyncItemDTO, WalletDTO } from "@/types/api";
import { GmailConfirmSheet } from "./GmailConfirmSheet";

function institutionName(item: GmailSyncItemDTO): string | null {
  const key = item.detectedInstitutionKey;
  if (key) {
    return key.length <= 4
      ? key.toUpperCase()
      : key.replace(/\b\w/g, (char) => char.toUpperCase());
  }
  return item.extracted?.sourceInstitution?.trim() || null;
}

function amountLabel(item: GmailSyncItemDTO): string {
  const amount = item.extracted?.amountMinor;
  const currency = item.extracted?.currencyCode;
  if (amount === null || amount === undefined) return "Nominal belum terbaca";
  if (currency && currency !== "IDR") return `${currency} ${amount}`;
  return formatIDR(amount);
}

function reasonPhrase(item: GmailSyncItemDTO): string {
  if (item.extracted?.isCashWithdrawal) {
    return "terdeteksi tarik tunai, pilih dompet fisik atau ubah ke uang keluar.";
  }
  if (item.status === "DUPLICATE") return "mirip transaksi yang sudah ada.";
  switch (item.routingReason) {
    case "AMBIGUOUS_MULTIPLE_WALLETS":
      return "menunggu pilihan dompet.";
    case "UNMATCHED":
      return "dompetnya belum cocok.";
    default:
      return "perlu dicek sebelum disimpan.";
  }
}

function itemSummary(item: GmailSyncItemDTO): string {
  const bank = institutionName(item);
  const account = item.detectedAccountLast4 ?? item.extracted?.accountLast4 ?? null;
  const source = bank ? ` (${bank}${account ? ` *${account}` : ""})` : "";
  return `${amountLabel(item)}${source} ${reasonPhrase(item)}`;
}

export function GmailReviewFlow({
  refreshToken,
  openItemId,
  onOpenItemHandled,
  onConfirmed,
  onSkipped,
  onNotice,
}: {
  refreshToken: number;
  openItemId?: string;
  onOpenItemHandled?: () => void;
  onConfirmed: (message: string) => void;
  onSkipped: (message: string) => void;
  onNotice?: (message: string) => void;
}) {
  const [items, setItems] = useState<GmailSyncItemDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [walletList, setWalletList] = useState<WalletDTO[]>([]);
  const [walletsLoading, setWalletsLoading] = useState(false);
  const [sheetItem, setSheetItem] = useState<GmailSyncItemDTO | null>(null);
  const handledOpenIdRef = useRef<string | null>(null);
  const walletsRequestedRef = useRef(false);

  const loadWallets = useCallback(async () => {
    if (walletsRequestedRef.current && walletList.length > 0) return;
    walletsRequestedRef.current = true;
    setWalletsLoading(true);
    try {
      const response = await apiRequest<{ wallets: WalletDTO[] }>("/api/wallets?view=active");
      if (response.ok) {
        setWalletList(
          (response.data?.wallets ?? []).filter((wallet) => wallet.archivedAt === null),
        );
      }
    } catch {
      /* The review sheet shows its own validation when wallets are unavailable. */
    } finally {
      setWalletsLoading(false);
    }
  }, [walletList.length]);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    const load = async () => {
      try {
        const [needsReview, duplicates] = await Promise.all([
          apiRequest<{ items: GmailSyncItemDTO[] }>(
            "/api/integrations/gmail/items?status=NEEDS_REVIEW&limit=50",
          ),
          apiRequest<{ items: GmailSyncItemDTO[] }>(
            "/api/integrations/gmail/items?status=DUPLICATE&limit=50",
          ),
        ]);
        if (!active) return;
        if (!needsReview.ok || !duplicates.ok) {
          setError(
            needsReview.data?.error?.message ??
              duplicates.data?.error?.message ??
              "Slip Gmail belum bisa dimuat.",
          );
          return;
        }
        const combined = [...(needsReview.data?.items ?? []), ...(duplicates.data?.items ?? [])]
          .sort(
            (a, b) =>
              new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime() ||
              b.id.localeCompare(a.id),
          );
        setItems(combined);
        setError(null);
      } catch {
        if (active) setError("Slip Gmail belum bisa dimuat.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [refreshToken, reloadToken]);

  useEffect(() => {
    if (!openItemId) {
      handledOpenIdRef.current = null;
      return;
    }
    if (loading) return;
    if (handledOpenIdRef.current === openItemId) return;
    handledOpenIdRef.current = openItemId;
    if (error) return;
    const found = items.find((item) => item.id === openItemId);
    if (found) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSheetItem(found);
      void loadWallets();
    } else {
      onNotice?.("Slip Gmail ini sudah tidak menunggu konfirmasi.");
    }
    onOpenItemHandled?.();
  }, [error, items, loadWallets, loading, onNotice, onOpenItemHandled, openItemId]);

  const openReview = (item: GmailSyncItemDTO) => {
    setSheetItem(item);
    void loadWallets();
  };

  const handleConfirmed = (message: string) => {
    setSheetItem(null);
    setReloadToken((token) => token + 1);
    onConfirmed(message);
  };

  const handleSkipped = (message: string) => {
    setSheetItem(null);
    setReloadToken((token) => token + 1);
    onSkipped(message);
  };

  return (
    <>
      {error && items.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-danger-border bg-danger-bg px-4 py-3">
          <p className="text-xs font-medium text-danger">{error}</p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setReloadToken((token) => token + 1)}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Coba lagi
          </Button>
        </div>
      ) : items.length > 0 ? (
        <section
          aria-label="Slip Gmail perlu konfirmasi"
          className="flex flex-col gap-3 rounded-2xl border border-warning-border bg-warning-bg p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-warning">
                {items.length} slip Gmail perlu konfirmasi
              </h2>
              <p className="mt-0.5 break-words text-xs text-warning">
                {itemSummary(items[0]!)}
                {items.length > 1 ? ` +${items.length - 1} lainnya.` : ""}
              </p>
            </div>
          </div>
          <Button size="sm" className="shrink-0" onClick={() => openReview(items[0]!)}>
            Tinjau
          </Button>
        </section>
      ) : null}

      {sheetItem ? (
        <GmailConfirmSheet
          key={sheetItem.id}
          item={sheetItem}
          wallets={walletList}
          walletsLoading={walletsLoading}
          onClose={() => setSheetItem(null)}
          onConfirmed={handleConfirmed}
          onSkipped={handleSkipped}
        />
      ) : null}
    </>
  );
}
