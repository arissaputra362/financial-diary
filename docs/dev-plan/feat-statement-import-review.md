# Dev Plan: Review Impor Mutasi (Kejar Catatan)

**Spec:** `docs/spec/feat-statement-import-review.md`
**Design:** `docs/design/09-statement-import-review.md`
**Status:** Perbaikan edit draft dan QA browser selesai 2026-12-11

## Rencana

1. Tandai kredit dari PDF/CSV/XLSX yang keterangannya atau kolom tipe sumber menyerupai transfer masuk sebagai `NEEDS_REVIEW` dan keluarkan dari pilihan otomatis.
2. Pertahankan transfer debit sebagai transfer keluar yang perlu penentuan dompet tujuan.
3. Perjelas perubahan status baris pada preview ketika baris keluar dari filter yang aktif.
4. Verifikasi parser, status baris, tipe data, lint, dan tampilan bila dependensi lokal tersedia.

## Progress Log

| Tanggal | Kemajuan | Bukti |
|---|---|---|
| 2026-12-11 | Riset alur menunjukkan PDF mengklasifikasikan semua kredit sebagai uang masuk, tanpa memeriksa keterangan transfer; halaman preview memakai filter status yang langsung menghilangkan baris setelah status berubah. | Review `pdf-parser.ts`, `ImportReviewView.tsx`, `imports.ts`; riset praktik review statement WonderMoney dan Taiga Finance. |
| 2026-12-11 | PDF dan tabular parser kini memeriksa debit/kredit serta kata transfer, menandai kemungkinan transfer masuk, dan tidak memilih transfer untuk impor otomatis. Update row mempertahankan `NEEDS_REVIEW` sampai pengguna mengikutkan baris secara eksplisit; filter preview memberi pemberitahuan dan tautan saat status berubah. | Implementasi pada parser, `ImportService`, dan `ImportReviewView`. |
| 2026-12-11 | ESLint berkas terkait lulus. `tsc --noEmit` seluruh repo belum lulus karena Prisma Client hasil generate dan `LayoutProps` tidak tersedia; pemindaian galat untuk berkas yang diubah tidak menemukan masalah. Preview browser belum dapat dibuka karena `.env.local` dan server lokal tidak tersedia. | ESLint; TypeScript full-repo + filter berkas berubah; cek status server dan environment lokal. |
| 2026-12-11 | Edit kategori kini punya umpan balik simpan, hitungan batch bertahap mengikuti status terbaru, dan respons edit memakai filter yang aktif ketika respons tiba. Pemilihan dompet transfer tidak lagi langsung menyertakan baris; baris yang tadinya invalid kembali ke Perlu dicek sampai pengguna memilih ikutkan. Tes helper/service (23 tes) dan ESLint berkas terkait lulus. | `ImportReviewView.tsx`, `StatementImportSheet.tsx`, `imports.ts`; `bunx vitest run --pool=threads --maxWorkers=1 ...`; `bunx eslint ...`. |
| 2026-12-11 | QA browser: kategori Transportasi tetap tersimpan setelah batch ditutup dan dibuka kembali. Perubahan uang masuk ↔ transfer diperiksa, termasuk perpindahan Siap ↔ Perlu dicek, kebutuhan dompet pasangan, dan pemilihan ikutkan yang terpisah. Tidak ada transaksi buku kas yang disimpan. | Preview lokal `http://127.0.0.1:3010/transactions`, akun QA lokal, fixture `qa/fixtures/kejar-catatan-preview.csv`. |

## Keputusan Teknis

| Tanggal | Keputusan | Alasan |
|---|---|---|
| 2026-12-11 | Transfer masuk tidak disimpan sebagai transfer otomatis. Baris kredit yang terindikasi transfer tetap MONEY_IN tetapi NEEDS_REVIEW dan tidak dipilih. | Model transfer saat ini selalu membuat kaki keluar dari wallet batch; membalik arahnya tanpa pemodelan pasangan akan menghasilkan saldo yang salah. |
| 2026-12-11 | Filter tetap aktif setelah edit, dengan pemberitahuan status baru dan aksi untuk menampilkan baris yang berpindah. | Menjaga konteks filter pengguna sambil membuat baris yang berpindah tetap dapat ditemukan. |
