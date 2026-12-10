# Dev Plan: Financial Intelligence (Ringkasan v3.3)

- **Spec:** `docs/spec/feat-financial-intelligence.md` (FI-1 s.d. FI-6)
- **Design:** `docs/design/08-reporting.md` + mockup `financial-intelligence-preview/index.html`
- **Sistem desain:** `docs/revamp/docs/DESIGN_SYSTEM.md`, token di `app/globals.css`
- **Engineer:** Lukas · **Status:** implementasi · **Branch:** `feat/financial-intelligence`

## Ringkasan Teknis

Lima bagian baru dirender di `components/reports/MonthlyReport.tsx` dari satu respons
`GET /api/reports/monthly`. DTO `MonthlyReportDTO` mendapat field tambahan `intelligence`
yang dihitung server dari agregasi read-only. Route, deep link, periode (bulan/7d/30d/rentang),
cakupan, dompet, print/PDF, dan detail transaksi tetap seperti sekarang.

## Batas dan Prinsip

1. Tanpa tabel/kolom/migrasi/dependency baru. Sumber: `transaction` + `wallet`, `deleted_at IS NULL`.
2. Uang integer rupiah; agregasi SQL mengirim teks, service mengubah ke `number`.
3. Batas periode memakai `PeriodService` (Asia/Jakarta).
4. Kaki transfer (`transfer_group_id IS NOT NULL`) dikecualikan dari komposisi dan sinyal pengeluaran.
5. Cakupan Bersama/Pribadi tidak dicampur; `Semua` adalah gabungan eksplisit yang dihitung per cakupan lalu digabung.
6. Riwayat tiga bulan = tiga bulan kalender lengkap sebelum periode terpilih. Bila salah satu bulan
   tidak punya transaksi, `historyComplete=false` dan turunan (runway, dana darurat, cicilan) tidak tersedia.
7. Input cicilan aktif hanya state komponen; tidak dikirim ke server dan tidak disimpan.

## Kontrak API

`GET /api/reports/monthly` (tidak berubah). Respons `MonthlyReportDTO` ditambah:

```ts
intelligence: ReportIntelligenceDTO
```

- `cashflow`: pemasukan, pengeluaran, surplus, pembanding periode sebelumnya, rasio tersimpan, rata-rata keluar/hari.
- `safety`: laju belanja (batas aman dari budget, rata-rata aktual, sisa hari, estimasi), runway, rata-rata 3 bulan, status riwayat, status budget, dana darurat.
- `expenses`: total, kategori (nominal, porsi, pembanding bulan lalu, rata-rata 3 bulan, perubahan), pola rutin, `other`.
- `installment`: rata-rata pemasukan/pengeluaran, surplus terendah, status riwayat.
- `history`: tiga bulan (bulan, status data, masuk, keluar, surplus).

`ReportCategorySignalDTO.name` memakai key kategori tersimpan (mis. `food`, `other`) atau `""` untuk tanpa kategori.

## Server

| File | Perubahan |
|---|---|
| `types/api.ts` | DTO baru + `intelligence` pada `MonthlyReportDTO`. |
| `lib/server/repositories/reports.ts` | `categorySums`, `monthlyCategorySums`, `recurringPatterns`, `budgetForPeriod` (read-only, scoped, transfer dikecualikan). |
| `lib/server/services/report-intelligence.ts` | Builder murni: cashflow, safety, expenses, installment, history; merge antar cakupan. |
| `lib/server/services/report.ts` | `get()` menghitung periode riwayat, membaca budget yang cocok, dan memanggil builder; `combineMonthlyReports` menggabungkan intelligence. |
| `lib/server/testing/report-fakes.ts` | Implementasi fake untuk empat method baru. |

Aturan hitung:

- `surplus = moneyIn - moneyOut` (tanpa transfer).
- `avg3m = round(sum(3 bulan) / 3)` hanya bila `historyComplete`.
- `runway = max(0, closing) / avg3mExpense` (bulan, 1 desimal).
- `target dana darurat = round(avg3mExpense × (Pribadi ? 3 : 6))`.
- `laju`: `elapsed` = hari berjalan untuk periode aktif, seluruh hari untuk periode lampau.
- `batas aman/hari = round(max(0, budget - budgetSpent) / sisa hari)` hanya bila periode bulan berjalan,
  tidak ada filter dompet, dan ada budget yang cocok; budget dibaca read-only, tanpa tulis/siklus.
  `budgetSpent` mengikuti BudgetService: Bersama menjumlah MONEY_OUT reguler dan transfer Bersama ke
  Pribadi; Pribadi menjumlah MONEY_OUT reguler pada dompet milik pengguna.
- `rata-rata aktual = moneyOut / elapsed`, selalu terpisah dari batas aman.
- Pola rutin: label `merchant ?? note ?? kategori`, muncul di >= 2 bulan berbeda; nominal = median bulanan.
- `Semua`: kategori yang hanya punya riwayat di satu cakupan tetap dijumlahkan untuk pembanding;
  baris current yang tidak ada dihitung nol.

## Client

| File | Perubahan |
|---|---|
| `components/reports/MonthlyReport.tsx` | Lima bagian utama, state input cicilan, details harian, loading/error/empty. |
| `components/reports/IntelligenceSections.tsx` | Komponen presentasional lima bagian; rincian pemasukan menjadi disclosure di dalam Arus Kas. |
| `components/reports/installment.ts` | Fungsi murni kapasitas cicilan v3.3 + prioritas kategori (tanpa ambang). |
| `components/reports/report-pdf.ts` | Tetap memakai angka DTO yang sama; tidak ada angka baru yang dikarang. |

- Komponen memakai token yang ada (`surface-hero`, `text-ink`, `bg-card`, `text-green`, `text-danger`,
  `bg-mint`, `text-warning`) dan pola kartu laporan. Tanpa gradient baru, tanpa sistem desain kedua.
- Target sentuh >= 44px, aksi mobile selebar layar, fokus terlihat, teks alternatif grafik.
- Pertahankan `BalanceMovementChart` dan rincian harian `<details>`, tetapi tempatkan `Jejak saldo`
  dan `Saldo harian` di dalam satu kartu bersama. Susunan mobile vertikal; pada breakpoint Tailwind
  `md` (768 CSS px) ke atas, dua kolom berdampingan. Tidak ada perubahan pada nilai DTO, invarian
  saldo, transfer, cakupan, atau perhitungan grafik.
- Panel cicilan memakai judul `Ringkasan analisis`, status `Analisis aktif`, dan kontrol tutup/buka.
  Awal terbuka; toggle lokal saja (tanpa storage, API, atau DTO baru), mempertahankan input cicilan
  dan disclosure `Cara hitung` saat dibuka kembali, lalu kembali terbuka setelah reload/remount.
  Konten panel tetap masuk print/PDF sesuai perilaku yang sudah ada, walau sedang ditutup di layar.
- Kriteria aksesibilitas untuk kontrol toggle: label aksesibel dan `aria-expanded` sinkron, dapat
  dioperasikan dengan keyboard/sentuhan, fokus terlihat, target 44×44 CSS px, serta kontras teks
  minimal 4.5:1 dalam tema terang dan gelap. UX Pro Max: `Interaction / Focus States` dan
  `Accessibility / Target Size (Minimum)`; 44×44 adalah standar produk, lebih ketat daripada batas
  minimum web pada hasil panduan.
- Verifikasi visual pada 375/768/1024/1440 CSS px; tidak ada clipping atau scroll horizontal halaman.
  Pastikan state loading/error/empty/riwayat belum lengkap yang sudah ditetapkan tetap benar.

## Test

- Unit builder: surplus, rata-rata 3 bulan, runway, dana darurat (3x/6x), status riwayat tidak lengkap.
- Unit: transfer dikecualikan dari komposisi; kategori `null` tetap terpisah dari `other`; kategori `other` tetap tampil tanpa ambang.
- Unit: batas aman budget tersedia, budget kosong, periode bukan bulan, dan periode lampau.
- Unit: merge `Semua` menjumlahkan pembanding kategori dari cakupan yang hanya punya riwayat.
- Unit: kapasitas cicilan v3.3 (batas aman/toleransi, pembatas, uji ketahanan) dan input tidak dipersistensi.
- Route: respons memuat `intelligence`, scope/dompet mempersempit angka, kategori konsisten dengan total,
  budget cocok terbaca, dan rentang kustom menandai batas harian tidak tersedia.
- Gate: `vitest` terarah, `eslint`, `tsc --noEmit`, `next build`.
- Paritas mockup: verifikasi satu kartu bersama Jejak saldo + Saldo harian pada 375/768/1024/1440;
  dua kolom mulai `md`, bertumpuk di bawahnya; data kedua area identik dengan DTO yang sama.
- Ringkasan analisis: verifikasi judul/status/control, default terbuka, tutup lalu buka tanpa kehilangan
  input atau disclosure, reload kembali terbuka, tidak ada request/storage baru, dan hasil print/PDF
  tetap mengikuti kontrak existing.

## Risiko dan keputusan

- Agregasi tambahan menambah query per request (maksimal tiga read-only kecil); dipantau di test route.
- `Semua` menggabungkan dua laporan; merge diuji agar tidak menjumlahkan rata-rata secara keliru.
- Print/PDF tidak menambah bagian analitis baru; angka yang sudah ada tetap identik (parity).
- Breakdown pemasukan/pengeluaran kini mengikuti aturan transfer-exclusion, sehingga PDF dan layar memakai angka yang sama.
- Budget dibaca read-only dari baris periode yang cocok; tidak ada penulisan budget atau perubahan siklus.
  Tanpa budget cocok, batas aman/hari tidak tersedia dan hanya rata-rata aktual yang ditampilkan.
- Paritas layout terhadap mockup owner-approved v3.3 tidak mengubah rumus atau sumber angka.
  Arahan layout lama di `docs/spec/feat-reporting.md` dan `docs/design/08-reporting.md` masih
  menggambarkan Jejak saldo dan grafik sebagai elemen terpisah; pembaruan dokumen tersebut tidak
  termasuk scope ini.

## Keputusan Teknis

| Tanggal | Keputusan | Alasan |
|---|---|---|
| 2026-12-09 | Pengeluaran budget Bersama mengikuti `BudgetService`, termasuk transfer Bersama ke Pribadi; data tetap read-only. | Menyamakan sisa budget pada Batas Aman dengan kartu Budget tanpa mengubah budget atau siklus. |

## Progress Log

| Tanggal | Update | Verifikasi | Sisa |
|---|---|---|---|
| 2026-12-09 | Rincian pemasukan terbuka saat print, target kontrol filter minimal 44px, dan regression test kategori `null` ditambahkan. | 65 file / 669 test lulus; typecheck dan build lulus; lint 0 error, 14 warning di file yang tidak berubah; `git diff --check` bersih. | Visual live light/dark, mobile/desktop, print, dan integrasi DB terisolasi belum dijalankan. |
