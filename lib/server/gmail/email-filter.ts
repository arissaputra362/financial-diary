/* Rule-based pre-filter (AC-F9-4): drop OTP, login alerts, newsletters, and promos before Gemini. */

export type SlipCandidateInput = {
  sender: string;
  subject: string;
  snippet: string;
  /** Plain-text body prefix; checked for OTP/verification secrets before any model call. */
  bodyText?: string;
};

export type SlipCandidateResult = {
  isCandidate: boolean;
  reason: string;
  senderDomain: string | null;
  guessedInstitutionKey: string | null;
};

type InstitutionRule = {
  key: string;
  aliases: string[];
  domains: string[];
};

/* Longest aliases first so "bank central asia" wins over "bca". */
const INSTITUTIONS: InstitutionRule[] = [
  {
    key: "bca",
    aliases: ["bank central asia", "klikbca", "bca"],
    domains: ["bca.co.id"],
  },
  {
    key: "mandiri",
    aliases: ["bank mandiri", "livin by mandiri", "livin", "mandiri"],
    domains: ["bankmandiri.co.id", "mandiri.com"],
  },
  {
    key: "bri",
    aliases: ["bank rakyat indonesia", "brimo", "bri"],
    domains: ["bri.co.id", "bri.com"],
  },
  {
    key: "bni",
    aliases: ["bank negara indonesia", "bni"],
    domains: ["bni.co.id", "bni.com"],
  },
  {
    key: "bsi",
    aliases: ["bank syariah indonesia", "bsi"],
    domains: ["bankbsi.co.id", "bsi.co.id"],
  },
  {
    key: "jago",
    aliases: ["bank jago", "jago"],
    domains: ["bankjago.com", "jago.com"],
  },
  {
    key: "seabank",
    aliases: ["sea bank", "seabank"],
    domains: ["seabank.co.id"],
  },
  {
    key: "jenius",
    aliases: ["bank btpns", "btpn", "jenius"],
    domains: ["jenius.com", "btpn.com"],
  },
  {
    key: "permata",
    aliases: ["bank permata", "permata"],
    domains: ["permatabank.com"],
  },
  {
    key: "cimb",
    aliases: ["cimb niaga", "cimb"],
    domains: ["cimbniaga.co.id", "cimb.com"],
  },
  {
    key: "danamon",
    aliases: ["bank danamon", "danamon"],
    domains: ["danamon.co.id"],
  },
  {
    key: "gopay",
    aliases: ["go pay", "gopay"],
    domains: ["gojek.com", "gopay.co.id"],
  },
  {
    key: "ovo",
    aliases: ["ovo"],
    domains: ["ovo.id"],
  },
  {
    key: "dana",
    aliases: ["dana"],
    domains: ["dana.id"],
  },
  {
    key: "shopeepay",
    aliases: ["shopee pay", "shopeepay"],
    domains: ["shopee.co.id"],
  },
  {
    key: "grab",
    aliases: ["grab"],
    domains: ["grab.com"],
  },
  {
    key: "tokopedia",
    aliases: ["tokopedia"],
    domains: ["tokopedia.com"],
  },
  {
    key: "qris",
    aliases: ["qris"],
    domains: ["qris.net"],
  },
];

const SORTED_ALIASES = INSTITUTIONS.flatMap((rule) =>
  rule.aliases.map((alias) => ({ key: rule.key, alias })),
).sort((a, b) => b.alias.length - a.alias.length);

export function normalizeInstitutionKey(input: string): string {
  const normalized = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(?:pt|cv|tbk)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return "";
  for (const item of SORTED_ALIASES) {
    if (normalized === item.alias) return item.key;
  }
  for (const item of SORTED_ALIASES) {
    if (containsPhrase(normalized, item.alias)) return item.key;
  }
  return normalized;
}

function containsPhrase(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(text);
}

export function extractSenderDomain(sender: string): string | null {
  const angleMatch = /<([^>]+)>/.exec(sender);
  const addressPart = (angleMatch?.[1] ?? sender).trim().toLowerCase();
  const email = /\b[^\s<>@]+@([^\s<>@]+)\b/.exec(addressPart)?.[1] ?? null;
  if (!email) return null;
  return email.replace(/[)>.,;]+$/g, "");
}

export function domainMatches(domain: string | null, allowedDomain: string): boolean {
  if (!domain) return false;
  const normalized = allowedDomain.toLowerCase().trim();
  return domain === normalized || domain.endsWith(`.${normalized}`);
}

function detectInstitution(text: string): string | null {
  const normalized = text.toLowerCase();
  for (const item of SORTED_ALIASES) {
    if (containsPhrase(normalized, item.alias)) return item.key;
  }
  return null;
}

const BLACKLIST_PATTERNS: Array<{ reason: string; pattern: RegExp }> = [
  {
    reason: "BLACKLIST_OTP",
    pattern:
      /\b(?:otp|tac|one[\s-]?time(?:\s+(?:password|code|pin))?|kode\s+(?:otp|verifikasi|rahasia|login|aktivasi|autentikasi)|verification\s+code|security\s+code|passcode|m[\s-]?pin|pin\s+anda|jangan\s+(?:berikan|bagikan|sebarkan)\s+(?:kode|otp|pin))\b/i,
  },
  { reason: "BLACKLIST_LOGIN_ALERT", pattern: /\b(?:login\s+alert|new\s+sign[\s-]?in|peringatan\s+login|login\s+baru|perangkat\s+baru|akun\s+anda\s+diakses|aktivitas\s+mencurigakan)\b/i },
  { reason: "BLACKLIST_PASSWORD", pattern: /\b(?:reset\s+password|atur\s+ulang\s+kata\s+sandi|lupa\s+kata\s+sandi|password\s+berhasil\s+diubah)\b/i },
  { reason: "BLACKLIST_NEWSLETTER", pattern: /\b(?:newsletter|unsubscribe|berhenti\s+berlangganan|tidak\s+ingin\s+menerima\s+email)\b/i },
  { reason: "BLACKLIST_PROMO", pattern: /\b(?:promo\s+spesial|penawaran\s+khusus|diskon\s+hingga|voucher\s+gratis|belanja\s+hemat|program\s+undian|flash\s+sale)\b/i },
];

/** Returns the blacklist reason when text looks like OTP/login/newsletter/promo. */
export function detectBlacklistReason(text: string): string | null {
  const normalized = text
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ");
  for (const rule of BLACKLIST_PATTERNS) {
    if (rule.pattern.test(normalized)) return rule.reason;
  }
  return null;
}

const CASH_WITHDRAWAL_PATTERN =
  /\b(?:tarik\s+tunai|tarikan\s+atm|penarikan\s+tunai|cash\s+withdrawal|atm\s+withdrawal)\b/i;

/** True when the slip text describes a cash withdrawal / ATM withdrawal. */
export function detectCashWithdrawal(text: string): boolean {
  return CASH_WITHDRAWAL_PATTERN.test(text.replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " "));
}

/** True only when the sender domain belongs to the curated bank/e-wallet catalog. */
export function isKnownInstitutionDomain(domain: string | null): boolean {
  if (!domain) return false;
  return INSTITUTIONS.some((institution) =>
    institution.domains.some((allowed) => domainMatches(domain, allowed)),
  );
}

const TRANSACTION_KEYWORDS = [
  "bukti transfer",
  "transfer berhasil",
  "transaksi berhasil",
  "pembayaran berhasil",
  "pembayaran diterima",
  "e-receipt",
  "struk elektronik",
  "invoice",
  "notifikasi transaksi",
  "tarik tunai",
  "tarikan atm",
  "transaksi debit",
  "transaksi kredit",
  "debit sebesar",
  "kredit sebesar",
  "kartu debit",
  "kartu kredit",
  "qris",
];

export function evaluateSlipCandidate(input: SlipCandidateInput): SlipCandidateResult {
  const sender = input.sender ?? "";
  const subject = input.subject ?? "";
  const snippet = input.snippet ?? "";
  const bodyPrefix = (input.bodyText ?? "").slice(0, 4_000);
  const combined = `${subject}\n${snippet}`;
  const senderDomain = extractSenderDomain(sender);
  const senderLabel = sender.replace(/<[^>]*>/g, " ");

  const blacklistReason =
    detectBlacklistReason(`${combined}\n${bodyPrefix}`) ?? detectBlacklistReason(senderLabel);
  if (blacklistReason) {
    return {
      isCandidate: false,
      reason: blacklistReason,
      senderDomain,
      guessedInstitutionKey: null,
    };
  }

  let guessedInstitutionKey: string | null = null;
  for (const institution of INSTITUTIONS) {
    if (institution.domains.some((domain) => domainMatches(senderDomain, domain))) {
      guessedInstitutionKey = institution.key;
      break;
    }
  }
  if (!guessedInstitutionKey) {
    guessedInstitutionKey = detectInstitution(`${senderLabel} ${combined}`);
  }

  if (guessedInstitutionKey) {
    return {
      isCandidate: true,
      reason: "INSTITUTION_MATCH",
      senderDomain,
      guessedInstitutionKey,
    };
  }

  const normalized = combined.toLowerCase();
  if (TRANSACTION_KEYWORDS.some((keyword) => normalized.includes(keyword))) {
    return {
      isCandidate: true,
      reason: "TRANSACTION_KEYWORD",
      senderDomain,
      guessedInstitutionKey: null,
    };
  }

  return {
    isCandidate: false,
    reason: "NO_MATCH",
    senderDomain,
    guessedInstitutionKey: null,
  };
}
