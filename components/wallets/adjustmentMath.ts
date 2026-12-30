import { roundMoneyValue } from "@/lib/money-input";
import type { WalletDTO } from "@/types/api";

export interface AdjustmentChange {
  wallet: WalletDTO;
  oldBalance: number;
  newBalance: number;
  diff: number;
  note: string;
}

export function parseActualBalance(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function diffForWallet(wallet: WalletDTO, raw: string | undefined): number | null {
  const actual = parseActualBalance(raw);
  if (actual === null) return null;
  return roundMoneyValue(actual - wallet.balanceMinor);
}

export function buildAdjustmentChanges(
  wallets: readonly WalletDTO[],
  selectedIds: readonly string[],
  drafts: Record<string, string>,
  customNotes: Record<string, string>,
  globalNote: string,
): AdjustmentChange[] {
  const selected = new Set(selectedIds);
  const fallbackNote = globalNote.trim() || "Penyesuaian saldo";
  const changes: AdjustmentChange[] = [];
  for (const wallet of wallets) {
    if (!selected.has(wallet.id)) continue;
    const actual = parseActualBalance(drafts[wallet.id]);
    if (actual === null) continue;
    const diff = roundMoneyValue(actual - wallet.balanceMinor);
    if (diff === 0) continue;
    changes.push({
      wallet,
      oldBalance: wallet.balanceMinor,
      newBalance: actual,
      diff,
      note: customNotes[wallet.id]?.trim() || fallbackNote,
    });
  }
  return changes;
}

export function netByScope(changes: readonly AdjustmentChange[]): {
  personalNet: number;
  sharedNet: number;
  outPersonal: number;
  outShared: number;
} {
  let personalNet = 0;
  let sharedNet = 0;
  let outPersonal = 0;
  let outShared = 0;
  for (const change of changes) {
    if (change.wallet.scope === "PERSONAL") {
      personalNet = roundMoneyValue(personalNet + change.diff);
      if (change.diff < 0) outPersonal = roundMoneyValue(outPersonal + Math.abs(change.diff));
    } else {
      sharedNet = roundMoneyValue(sharedNet + change.diff);
      if (change.diff < 0) outShared = roundMoneyValue(outShared + Math.abs(change.diff));
    }
  }
  return { personalNet, sharedNet, outPersonal, outShared };
}
