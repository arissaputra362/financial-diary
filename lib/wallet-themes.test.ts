import { describe, expect, it } from "vitest";
import { resolveWalletCardTheme } from "./wallet-themes";

function channelLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const red = Number.parseInt(clean.slice(0, 2), 16);
  const green = Number.parseInt(clean.slice(2, 4), 16);
  const blue = Number.parseInt(clean.slice(4, 6), 16);
  return (
    0.2126 * channelLuminance(red) +
    0.7152 * channelLuminance(green) +
    0.0722 * channelLuminance(blue)
  );
}

function contrastWithWhite(hex: string): number {
  return 1.05 / (relativeLuminance(hex) + 0.05);
}

describe("resolveWalletCardTheme", () => {
  it("maps popular Indonesian institutions regardless of casing or spacing", () => {
    expect(resolveWalletCardTheme("Bank BCA", "SHARING").key).toBe("bca");
    expect(resolveWalletCardTheme("  bank  bri ", "PERSONAL").key).toBe("bri");
    expect(resolveWalletCardTheme("MANDIRI", "SHARING").key).toBe("mandiri");
    expect(resolveWalletCardTheme("BNI", "PERSONAL").key).toBe("bni");
    expect(resolveWalletCardTheme("ShopeePay", "PERSONAL").key).toBe("seabank");
    expect(resolveWalletCardTheme("SeaBank", "SHARING").key).toBe("seabank");
    expect(resolveWalletCardTheme("OVO", "PERSONAL").key).toBe("ovo");
    expect(resolveWalletCardTheme("GoPay", "PERSONAL").key).toBe("gopay");
    expect(resolveWalletCardTheme("BSI", "SHARING").key).toBe("bsi");
    expect(resolveWalletCardTheme("Bank Syariah Indonesia", "PERSONAL").key).toBe("bsi");
    expect(resolveWalletCardTheme("Bank Jago", "PERSONAL").key).toBe("jago");
    expect(resolveWalletCardTheme("Permata", "SHARING").key).toBe("permata");
    expect(resolveWalletCardTheme("PermataBank", "PERSONAL").key).toBe("permata");
    expect(resolveWalletCardTheme("DANA", "PERSONAL").key).toBe("dana");
    expect(resolveWalletCardTheme("Bank Rakyat Indonesia", "SHARING").key).toBe("bri");
  });

  it("matches keywords on token boundaries instead of substrings", () => {
    expect(resolveWalletCardTheme("Bank Danamon", "SHARING").key).toBe("shared");
    expect(resolveWalletCardTheme("Danamon", "PERSONAL").key).toBe("personal");
    expect(resolveWalletCardTheme("Bank DANA Indonesia", "SHARING").key).toBe("dana");
  });

  it("falls back to the FinDiary green or teal palette for unknown institutions", () => {
    expect(resolveWalletCardTheme(null, "SHARING").key).toBe("shared");
    expect(resolveWalletCardTheme("", "PERSONAL").key).toBe("personal");
    expect(resolveWalletCardTheme("Dompet Kustom", "SHARING").key).toBe("shared");
    expect(resolveWalletCardTheme("Koperasi Kita", "PERSONAL").key).toBe("personal");
  });

  it("keeps white text at WCAG AA contrast (>= 4.5:1) on every gradient stop", () => {
    const names = [
      "Bank BCA",
      "BRI",
      "Mandiri",
      "BNI",
      "SeaBank",
      "OVO",
      "GoPay",
      "BSI",
      "Jago",
      "Permata",
      "DANA",
      null,
    ];
    const seen = new Set<string>();
    for (const name of names) {
      for (const scope of ["SHARING", "PERSONAL"] as const) {
        const theme = resolveWalletCardTheme(name, scope);
        if (seen.has(`${theme.key}:${scope}`)) continue;
        seen.add(`${theme.key}:${scope}`);
        for (const stop of theme.colors) {
          expect(contrastWithWhite(stop), `${theme.key} ${stop}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
