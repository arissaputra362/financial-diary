/*
  Institution-name normalization & search matching (T-011 / A-54, A-57).

  `normalizeInstitutionName` is shared by the server (Quick Add, duplicate
  detection, storage) and the client picker so both compare names identically.
  The rule is Unicode NFKC, trim, collapse internal whitespace, then case-fold
  with `toLowerCase()`.

  Search matching (`institutionMatchesQuery` / `scoreInstitutionMatch`) layers
  common Indonesian bank abbreviations, brand aliases, and word-initial
  acronyms on top of substring matching so searching "BCA" suggests
  "PT BANK CENTRAL ASIA Tbk" first without changing stored names.
*/

export const INSTITUTION_NAME_MAX_LENGTH = 80;

const CORPORATE_NOISE_WORDS = new Set([
  "pt",
  "tbk",
  "persero",
  "ltd",
  "ag",
  "n",
  "a",
  "na",
  "limited",
  "dan",
]);

/**
 * Maps normalized official bank names to common Indonesian abbreviations and
 * retail brand names that do not appear verbatim in the OJK legal name.
 */
const INSTITUTION_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "pt bank central asia tbk": ["bca"],
  "pt bank digital bca": ["blu", "blu bca", "bca digital"],
  "pt bank rakyat indonesia (persero) tbk": ["bri"],
  "pt bank negara indonesia (persero) tbk": ["bni"],
  "pt bank tabungan negara (persero) tbk": ["btn"],
  "pt bank syariah indonesia tbk": ["bsi"],
  "pt bank mandiri (persero) tbk": ["mandiri", "livin"],
  "pt bank danamon indonesia tbk": ["danamon", "bdi"],
  "pt bank permata tbk": ["permata", "permatabank"],
  "pt bank maybank indonesia tbk": ["maybank", "bii"],
  "pt bank pan indonesia tbk": ["panin", "bank panin"],
  "pt bank cimb niaga tbk": ["cimb", "niaga", "octo"],
  "pt bank uob indonesia": ["uob", "tmrw"],
  "pt bank ocbc nisp tbk": ["ocbc", "nisp"],
  "pt bank smbc indonesia, tbk": ["smbc", "btpn", "jenius"],
  "pt bank btpn syariah tbk": ["btpn syariah", "btpns"],
  "pt bank kb indonesia tbk": ["kb", "bukopin", "kb bukopin", "kb bank"],
  "pt bank kb bukopin syariah": ["kb bukopin syariah", "bukopin syariah"],
  "pt bank neo commerce tbk": ["bnc", "neo", "neobank", "bank neo"],
  "pt bank seabank indonesia": ["seabank", "sea bank", "shopee"],
  "pt bank jago tbk": ["jago", "artos"],
  "pt super bank indonesia": ["superbank", "super bank"],
  "pt allo bank indonesia tbk": ["allo", "allobank", "allo bank"],
  "pt krom bank indonesia tbk": ["krom", "krom bank"],
  "pt bank saqu indonesia": ["saqu", "bank saqu"],
  "pt bank raya indonesia tbk": ["raya", "bank raya", "bri agro"],
  "pt bank nationalnobu tbk": ["nobu", "bank nobu"],
  "pt bank muamalat indonesia tbk": ["muamalat", "bmi"],
  "pt bank mega tbk": ["mega", "bank mega"],
  "pt bank sinarmas tbk": ["sinarmas"],
  "pt bank hsbc indonesia": ["hsbc"],
  "pt bank dbs indonesia": ["dbs", "digibank"],
  "pt bpd jawa barat dan banten tbk": ["bjb", "bank bjb"],
  "pt bank jabar banten syariah": ["bjb syariah", "bjbs"],
  "pt bpd dki": ["bank dki", "dki", "bank jakarta"],
  "pt bpd daerah istimewa yogyakarta": ["bpd diy", "bank diy", "diy"],
  "pt bpd jawa tengah": ["bank jateng", "jateng"],
  "pt bpd jawa timur tbk": ["bank jatim", "jatim"],
  "pt bpd jambi": ["bank jambi", "jambi"],
  "pt bpd sumatera utara": ["bank sumut", "sumut"],
  "pt bpd sumatera selatan dan bangka belitung": ["bank sumsel babel", "sumselbabel", "sumsel babel"],
  "pt bpd lampung": ["bank lampung", "lampung"],
  "pt bpd kalimantan selatan": ["bank kalsel", "kalsel"],
  "pt bpd kalimantan barat": ["bank kalbar", "kalbar"],
  "pt bpd kalimantan timur dan kalimantan utara": ["bank kaltimtara", "kaltimtara"],
  "pt bpd kalimantan tengah": ["bank kalteng", "kalteng"],
  "pt bpd sulawesi selatan dan sulawesi barat": ["bank sulselbar", "sulselbar"],
  "pt bpd sulawesi utara dan gorontalo": ["bank sulutgo", "sulutgo", "bsg"],
  "pt bank pembangunan daerah bali": ["bpd bali", "bank bali"],
  "pt bpd nusa tenggara timur": ["bank ntt", "ntt"],
  "pt bpd maluku dan maluku utara": ["bank maluku", "bank maluku malut"],
  "pt bpd papua": ["bank papua", "papua"],
  "pt bpd bengkulu": ["bank bengkulu", "bengkulu"],
  "pt bpd sulawesi tengah": ["bank sulteng", "sulteng"],
  "pt bpd sulawesi tenggara": ["bank sultra", "sultra"],
  "pt bpd banten tbk": ["bank banten", "banten"],
};

export function normalizeInstitutionName(input: string): string {
  return input.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

function extractTokens(normalized: string): string[] {
  return normalized
    .replace(/[^a-z0-9]+/gu, " ")
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
}

function extractAcronym(normalizedName: string): string {
  const words = extractTokens(normalizedName).filter((word) => !CORPORATE_NOISE_WORDS.has(word));
  return words.map((word) => word[0]).join("");
}

/**
 * Returns a positive relevance score when `query` matches `normalizedName`
 * (higher = stronger match), or `0` when there is no match.
 */
export function scoreInstitutionMatch(normalizedName: string, query: string): number {
  const normalizedQuery = normalizeInstitutionName(query);
  if (!normalizedQuery) return 1;

  const aliases = INSTITUTION_ALIASES[normalizedName] ?? [];
  if (aliases.some((alias) => alias === normalizedQuery)) {
    return 100;
  }

  const acronym = extractAcronym(normalizedName);
  const compactQuery = normalizedQuery.replace(/\s+/gu, "");
  if (compactQuery.length >= 2 && acronym === compactQuery) {
    return 95;
  }

  if (normalizedName.includes(normalizedQuery)) {
    const tokens = extractTokens(normalizedName);
    if (tokens.some((token) => token.startsWith(normalizedQuery))) {
      return 85;
    }
    return 80;
  }

  if (
    normalizedQuery.length >= 2 &&
    aliases.some((alias) => alias.startsWith(normalizedQuery) || alias.includes(normalizedQuery))
  ) {
    return 70;
  }

  const queryTokens = extractTokens(normalizedQuery);
  if (queryTokens.length > 1) {
    const haystack = `${normalizedName} ${aliases.join(" ")}`;
    if (queryTokens.every((token) => haystack.includes(token))) {
      return 65;
    }
  }

  if (compactQuery.length >= 2 && acronym.startsWith(compactQuery)) {
    return 60;
  }

  if (compactQuery.length >= 3) {
    const compactName = normalizedName.replace(/[^a-z0-9]+/gu, "");
    if (compactName.includes(compactQuery)) {
      return 55;
    }
  }

  return 0;
}

/** True when `query` matches an already-normalized institution name (including abbreviations). */
export function institutionMatchesQuery(normalizedName: string, query: string): boolean {
  return scoreInstitutionMatch(normalizedName, query) > 0;
}

/**
 * Filters and ranks institutions by query relevance while preserving the
 * incoming order on equal scores.
 */
export function rankInstitutionsByQuery<T extends { name: string }>(
  rows: readonly T[],
  query: string,
): T[] {
  const normalizedQuery = normalizeInstitutionName(query);
  if (!normalizedQuery) return [...rows];

  return rows
    .map((row, index) => ({
      row,
      index,
      score: scoreInstitutionMatch(normalizeInstitutionName(row.name), normalizedQuery),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.row);
}
