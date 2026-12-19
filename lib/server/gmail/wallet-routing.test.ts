import { describe, expect, it } from "vitest";
import { resolveTargetWallet } from "./wallet-routing";

const wallets = [
  { id: "bca-pribadi", name: "BCA Pribadi", scope: "PERSONAL" as const, institutionNames: ["Bank Central Asia"] },
  { id: "bca-bersama", name: "BCA Bersama", scope: "SHARING" as const, institutionNames: ["Bank Central Asia"] },
  { id: "jago-utama", name: "Jago Utama", scope: "PERSONAL" as const, institutionNames: ["Bank Jago"] },
  { id: "mandiri", name: "Mandiri Utama", scope: "PERSONAL" as const, institutionNames: ["Bank Mandiri"] },
  { id: "fallback", name: "Dompet Cadangan", scope: "SHARING" as const },
];

describe("resolveTargetWallet", () => {
  it("prefers RULE_EXACT (bank + last4) over institution rule and auto-match", () => {
    const result = resolveTargetWallet({
      rules: [
        { id: "r1", institutionKey: "bca", senderDomain: null, accountLast4: null, targetWalletId: "bca-bersama" },
        { id: "r2", institutionKey: "bca", senderDomain: null, accountLast4: "8821", targetWalletId: "bca-pribadi" },
      ],
      activeWallets: wallets,
      institutionKey: "bca",
      senderDomain: "bca.co.id",
      accountLast4: "8821",
      fallbackWalletId: null,
      useFallbackWallet: false,
    });
    expect(result).toEqual({ walletId: "bca-pribadi", reason: "RULE_EXACT", candidateWalletIds: [] });
  });

  it("uses RULE_INSTITUTION or sender-domain rule without last4", () => {
    expect(
      resolveTargetWallet({
        rules: [{ id: "r1", institutionKey: "bca", senderDomain: null, accountLast4: null, targetWalletId: "bca-bersama" }],
        activeWallets: wallets,
        institutionKey: "bca",
        senderDomain: null,
        accountLast4: "9999",
        fallbackWalletId: null,
        useFallbackWallet: false,
      }),
    ).toMatchObject({ walletId: "bca-bersama", reason: "RULE_INSTITUTION" });

    expect(
      resolveTargetWallet({
        rules: [{ id: "r1", institutionKey: "lain", senderDomain: "bankjago.com", accountLast4: null, targetWalletId: "jago-utama" }],
        activeWallets: wallets,
        institutionKey: null,
        senderDomain: "email.bankjago.com",
        accountLast4: null,
        fallbackWalletId: null,
        useFallbackWallet: false,
      }),
    ).toMatchObject({ walletId: "jago-utama", reason: "RULE_INSTITUTION" });
  });

  it("auto-matches when exactly one wallet matches via metadata or name", () => {
    expect(
      resolveTargetWallet({
        rules: [],
        activeWallets: wallets,
        institutionKey: "jago",
        senderDomain: null,
        accountLast4: null,
        fallbackWalletId: null,
        useFallbackWallet: false,
      }),
    ).toMatchObject({ walletId: "jago-utama", reason: "AUTO_MATCH_UNIQUE" });
  });

  it("returns AMBIGUOUS_MULTIPLE_WALLETS for two BCA wallets and lists candidates", () => {
    const result = resolveTargetWallet({
      rules: [],
      activeWallets: wallets,
      institutionKey: "bca",
      senderDomain: null,
      accountLast4: null,
      fallbackWalletId: "fallback",
      useFallbackWallet: true,
    });
    expect(result.reason).toBe("AMBIGUOUS_MULTIPLE_WALLETS");
    expect(result.walletId).toBeNull();
    expect(result.candidateWalletIds).toEqual(["bca-pribadi", "bca-bersama"]);
  });

  it("does not auto-save when a matched wallet rule points to an archived wallet", () => {
    const result = resolveTargetWallet({
      rules: [{ id: "r1", institutionKey: "bca", senderDomain: null, accountLast4: null, targetWalletId: "archived" }],
      activeWallets: wallets,
      institutionKey: "bca",
      senderDomain: null,
      accountLast4: null,
      fallbackWalletId: "fallback",
      useFallbackWallet: true,
    });
    expect(result.reason).toBe("UNMATCHED");
    expect(result.walletId).toBeNull();
  });

  it("uses fallback only when explicitly enabled, otherwise UNMATCHED", () => {
    expect(
      resolveTargetWallet({
        rules: [],
        activeWallets: wallets,
        institutionKey: "seabank",
        senderDomain: null,
        accountLast4: null,
        fallbackWalletId: "fallback",
        useFallbackWallet: false,
      }),
    ).toMatchObject({ reason: "UNMATCHED", walletId: null });

    expect(
      resolveTargetWallet({
        rules: [],
        activeWallets: wallets,
        institutionKey: "seabank",
        senderDomain: null,
        accountLast4: null,
        fallbackWalletId: "fallback",
        useFallbackWallet: true,
      }),
    ).toMatchObject({ reason: "FALLBACK", walletId: "fallback" });
  });
});
