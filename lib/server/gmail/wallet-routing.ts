import { domainMatches, normalizeInstitutionKey } from "./email-filter";

export type RoutingReason =
  | "RULE_EXACT"
  | "RULE_INSTITUTION"
  | "AUTO_MATCH_UNIQUE"
  | "AMBIGUOUS_MULTIPLE_WALLETS"
  | "UNMATCHED"
  | "FALLBACK";

export type RoutingRule = {
  id: string;
  institutionKey: string;
  senderDomain: string | null;
  accountLast4: string | null;
  targetWalletId: string;
};

export type RoutingWallet = {
  id: string;
  name: string;
  scope: "PERSONAL" | "SHARING";
  archivedAt?: Date | null;
  institutionNames?: string[];
};

export type WalletRoutingInput = {
  rules: RoutingRule[];
  activeWallets: RoutingWallet[];
  institutionKey: string | null;
  senderDomain: string | null;
  accountLast4: string | null;
  fallbackWalletId: string | null;
  useFallbackWallet: boolean;
};

export type WalletRoutingResult = {
  walletId: string | null;
  reason: RoutingReason;
  candidateWalletIds: string[];
};

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenContains(text: string, query: string): boolean {
  if (!query) return false;
  if (text === query) return true;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(text);
}

/* Match institution metadata/name using normalizeInstitutionKey aliases. */
export function walletMatchesInstitution(
  wallet: RoutingWallet,
  institutionKey: string | null,
): boolean {
  if (!institutionKey) return false;
  const key = normalizeInstitutionKey(institutionKey);
  if (!key) return false;
  const sources = [wallet.name, ...(wallet.institutionNames ?? [])];
  for (const source of sources) {
    const normalizedSource = normalizeText(source);
    if (!normalizedSource) continue;
    const canonicalSource = normalizeInstitutionKey(source);
    if (tokenContains(normalizedSource, key)) return true;
    if (canonicalSource && canonicalSource === key) return true;
  }
  return false;
}

export function resolveTargetWallet(input: WalletRoutingInput): WalletRoutingResult {
  const institutionKey = input.institutionKey
    ? normalizeInstitutionKey(input.institutionKey)
    : null;
  const activeById = new Map(input.activeWallets.map((wallet) => [wallet.id, wallet]));
  const activeWallet = (walletId: string) => activeById.get(walletId) ?? null;

  const rules = input.rules.map((rule) => ({
    ...rule,
    institutionKey: normalizeInstitutionKey(rule.institutionKey),
  }));

  /* Layer 1a: explicit rule matching bank + last4 wins over everything. */
  if (institutionKey && input.accountLast4) {
    const exact = rules.find(
      (rule) =>
        rule.institutionKey === institutionKey &&
        rule.accountLast4 === input.accountLast4,
    );
    if (exact) {
      return activeWallet(exact.targetWalletId)
        ? { walletId: exact.targetWalletId, reason: "RULE_EXACT", candidateWalletIds: [] }
        : { walletId: null, reason: "UNMATCHED", candidateWalletIds: [] };
    }
  }

  /* Layer 1b: explicit rule for the bank, or sender domain, without last4. */
  const institutionRules = rules.filter(
    (rule) => rule.accountLast4 === null && institutionKey && rule.institutionKey === institutionKey,
  );
  const domainRules = rules.filter(
    (rule) =>
      rule.accountLast4 === null &&
      rule.senderDomain &&
      input.senderDomain &&
      domainMatches(input.senderDomain, rule.senderDomain),
  );
  const rule = institutionRules[0] ?? domainRules[0];
  if (rule) {
    return activeWallet(rule.targetWalletId)
      ? { walletId: rule.targetWalletId, reason: "RULE_INSTITUTION", candidateWalletIds: [] }
      : { walletId: null, reason: "UNMATCHED", candidateWalletIds: [] };
  }

  /* Layer 2: automatic metadata match, only when exactly one wallet matches. */
  if (institutionKey) {
    const matches = input.activeWallets.filter((wallet) =>
      walletMatchesInstitution(wallet, institutionKey),
    );
    if (matches.length === 1) {
      return {
        walletId: matches[0]!.id,
        reason: "AUTO_MATCH_UNIQUE",
        candidateWalletIds: [],
      };
    }
    if (matches.length > 1) {
      return {
        walletId: null,
        reason: "AMBIGUOUS_MULTIPLE_WALLETS",
        candidateWalletIds: matches.map((wallet) => wallet.id),
      };
    }
  }

  /* Layer 3: explicit fallback only, never guessed. */
  if (input.useFallbackWallet && input.fallbackWalletId) {
    const fallback = activeWallet(input.fallbackWalletId);
    if (fallback) {
      return { walletId: fallback.id, reason: "FALLBACK", candidateWalletIds: [] };
    }
  }

  return { walletId: null, reason: "UNMATCHED", candidateWalletIds: [] };
}

export function routingReasonLabel(reason: string | null): string {
  switch (reason) {
    case "RULE_EXACT":
      return "Aturan bank dan 4 digit terakhir";
    case "RULE_INSTITUTION":
      return "Aturan bank";
    case "AUTO_MATCH_UNIQUE":
      return "Cocok otomatis dengan satu dompet";
    case "AMBIGUOUS_MULTIPLE_WALLETS":
      return "Cocok dengan beberapa dompet";
    case "FALLBACK":
      return "Dompet cadangan";
    default:
      return "Belum cocok dengan dompet";
  }
}
