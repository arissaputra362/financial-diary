# Panduan Regression & E2E Testing

Dokumen ini berisi daftar perintah untuk menjalankan **unit test** dan **Playwright E2E regression test** di **Financial Diary**.

> **Catatan port:** Playwright memakai server khusus di port **`3010`** (lihat `e2e/port.ts`).
> Pada Next.js 16, pastikan `bun dev` di port `3000` dihentikan terlebih dahulu agar tidak bentrok dengan lock `.next/dev/lock`.

---

## 1. Perintah Utama

| Tujuan | Perintah | Keterangan |
|---|---|---|
| **Regression cepat (Headless)** | `bun run test:regression` | Menjalankan seluruh unit test (`vitest`) + `e2e/full-regression.spec.ts` (mobile `390×844`, `--workers=2`) tanpa membuka jendela browser, lalu menyimpan laporan HTML. |
| **Regression cepat (Headed)** | `bun run test:regression:headed` | Menjalankan `e2e/full-regression.spec.ts` (mobile, `--workers=1`) dengan **jendela browser terlihat** agar alur UI bisa diamati langsung. |
| **Regression 3 Viewport (Headless)** | `bun run test:regression:matrix` | Menjalankan seluruh unit test + `e2e/full-regression.spec.ts` pada ketiga viewport (**mobile, tablet, desktop** — 21 blok skenario total, `--workers=1`). |
| **Semua spec E2E (Headless)** | `bun run test:regression:all` | Menjalankan seluruh unit test + **seluruh 5 spec aktif** di `e2e/` (`full-regression`, `ocr-retry`, `login-boot`, `smoke`, `theme`) pada 3 viewport (`mobile`, `tablet`, `desktop`). |
| **Semua spec E2E (Headed)** | `bun run test:regression:all:headed` | Menjalankan seluruh 5 spec aktif di `e2e/` dengan jendela browser terlihat. |
| **Buka laporan HTML** | `bun run test:e2e:report` | Membuka laporan hasil Playwright terakhir (`playwright-report/`). |

> **Daftar spec aktif di `e2e/`:** `full-regression.spec.ts` (master regression lintas fitur), `ocr-retry.spec.ts` (alur retry/privacy OCR struk), `login-boot.spec.ts` (SSR login & invite prefill), `smoke.spec.ts` (smoke dasar), dan `theme.spec.ts` (preferensi tema Light/Dark/System). Spec lama pra-FinDiary Revamp sudah dibersihkan.

---

## 2. Perintah Spesifik / Debugging

| Kebutuhan | Perintah |
|---|---|
| Hanya unit test | `bun run test` |
| Hanya `full-regression` di desktop | `bunx playwright test e2e/full-regression.spec.ts --project=desktop` |
| Hanya `full-regression` di tablet | `bunx playwright test e2e/full-regression.spec.ts --project=tablet` |
| Mode interaktif Playwright UI | `bunx playwright test e2e/full-regression.spec.ts --ui` |
| Jalankan satu skenario tertentu | `bunx playwright test e2e/full-regression.spec.ts -g "Wallet CRUD"` |
| Jalankan 1 kali dengan delay lambat (debug visual) | `bunx playwright test e2e/full-regression.spec.ts --project=mobile --headed --workers=1` |

---

## 3. Daftar Skenario

Rincian seluruh skenario (*happy path*, *negative case*, dan *edge case*) dipisahkan agar mudah dirawat:

- Lihat [`docs/testing-scenarios.md`](./testing-scenarios.md) (`AUTH-01..06`, `HOME-01..04`, `WAL-01..07`, `TRX-01..08`, `BUD-01..03`, `GOL-01..04`, `GLD-01..02`, `FAM-01`, `PRF-01`, `IMP-01..05`, `GML-01..05`).

---

## 4. Aturan Pemeliharaan

Sesuai `AGENTS.md`: setiap kali ada penambahan fitur atau perubahan alur UI / selector, perbarui `e2e/full-regression.spec.ts` (atau spec terkait di `e2e/`) pada sesi yang sama lalu verifikasi dengan:

```bash
bun run test:regression
```
