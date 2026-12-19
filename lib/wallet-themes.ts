export type WalletThemeScope = "SHARING" | "PERSONAL";

export interface WalletCardTheme {
  key: string;
  /** CSS background-image value applied to the wallet card. */
  gradient: string;
  /** Representative dark stops verified against white text (WCAG AA >= 4.5:1). */
  colors: readonly [string, string, string];
}

type Palette = {
  key: string;
  colors: [string, string, string];
};

const PALETTES: Record<string, Palette> = {
  bca: { key: "bca", colors: ["#0B3B70", "#082D58", "#041B36"] },
  bri: { key: "bri", colors: ["#00529C", "#003A75", "#00224A"] },
  mandiri: { key: "mandiri", colors: ["#1E3A5F", "#162C4A", "#7A5A12"] },
  bni: { key: "bni", colors: ["#005E5A", "#00423F", "#8A3B0B"] },
  seabank: { key: "seabank", colors: ["#A63A2B", "#7C2B20", "#4A1A13"] },
  ovo: { key: "ovo", colors: ["#4C1D95", "#3B1578", "#2E1065"] },
  gopay: { key: "gopay", colors: ["#047857", "#065F46", "#064E3B"] },
  bsi: { key: "bsi", colors: ["#0B5F45", "#084A36", "#063327"] },
  jago: { key: "jago", colors: ["#4A1D5E", "#3B174D", "#2A1038"] },
  permata: { key: "permata", colors: ["#0E5A6B", "#0A4452", "#072F39"] },
  dana: { key: "dana", colors: ["#075985", "#0C4A6E", "#082F49"] },
  shared: { key: "shared", colors: ["#0F7250", "#0B523A", "#083A29"] },
  personal: { key: "personal", colors: ["#0D6D66", "#0A4F4A", "#073A36"] },
};

const KEYWORD_GROUPS: ReadonlyArray<{ palette: string; keywords: readonly string[] }> = [
  { palette: "bca", keywords: ["bca", "bank central asia"] },
  { palette: "bri", keywords: ["bri", "bank rakyat indonesia"] },
  { palette: "mandiri", keywords: ["mandiri"] },
  { palette: "bni", keywords: ["bni", "bank negara indonesia"] },
  { palette: "seabank", keywords: ["seabank", "shopee", "shopeepay"] },
  { palette: "ovo", keywords: ["ovo"] },
  { palette: "gopay", keywords: ["gopay", "go pay"] },
  { palette: "bsi", keywords: ["bsi", "bank syariah indonesia"] },
  { palette: "jago", keywords: ["jago"] },
  { palette: "permata", keywords: ["permata", "permatabank"] },
  { palette: "dana", keywords: ["dana"] },
];

function normalizeInstitutionName(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    .toLocaleLowerCase("id-ID")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Matches whole keywords/phrases so "Danamon" never matches "dana". */
function matchesKeyword(normalized: string, keyword: string): boolean {
  const needle = normalizeInstitutionName(keyword);
  if (!needle) return false;
  return ` ${normalized} `.includes(` ${needle} `);
}

function toTheme(palette: Palette): WalletCardTheme {
  const [from, mid, to] = palette.colors;
  return {
    key: palette.key,
    gradient: `linear-gradient(135deg, ${from} 0%, ${mid} 52%, ${to} 100%)`,
    colors: palette.colors,
  };
}

/**
 * Deterministic institution theme for WalletCard (AC-TACT-6).
 * Unknown or missing institutions fall back to the FinDiary green/teal palettes,
 * which stay safe for white text on both Bersama and Pribadi cards.
 */
export function resolveWalletCardTheme(
  institutionName: string | null | undefined,
  scope: WalletThemeScope,
): WalletCardTheme {
  const normalized = normalizeInstitutionName(institutionName);
  if (normalized) {
    for (const group of KEYWORD_GROUPS) {
      if (group.keywords.some((keyword) => matchesKeyword(normalized, keyword))) {
        return toTheme(PALETTES[group.palette]);
      }
    }
  }
  return toTheme(scope === "SHARING" ? PALETTES.shared : PALETTES.personal);
}
