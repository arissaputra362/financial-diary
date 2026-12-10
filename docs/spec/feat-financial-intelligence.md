# Spec: Financial Intelligence (Ringkasan v3.3)

**Penulis:** System Analyst · **Tanggal:** 2026-12-09 · **Status:** Approved by owner (2026-12-09)
**PRD:** `docs/PRD.md#fitur-7-laporan-bulanan-ringkasan`
**Referensi desain:** mockup `financial-intelligence-preview/index.html` (owner-approved v3.3)
**Referensi sistem:** `docs/revamp/docs/DESIGN_SYSTEM.md`, `docs/design/08-reporting.md`
**Bergantung pada:** `feat-reporting.md` (route, periode, cakupan, transfer, print)

## Overview

Tab `Ringkasan` yang sudah ada menampilkan lima bagian analitis di atas data laporan yang sama:
arus kas, batas aman, pengeluaran dan perhatian, analisis cicilan, serta saldo dan pergerakan.
Semua angka uang berasal dari agregasi server. Client hanya merender DTO dan tidak menjumlahkan
baris transaksi. Tidak ada route, tabel, atau migrasi baru; tidak ada perubahan data transaksi.

Lima bagian yang mengikat:

1. **Arus Kas**: pemasukan, pengeluaran, surplus/defisit, dan perubahan terhadap periode sebelumnya.
2. **Batas Aman**: laju belanja harian, ketahanan saldo (runway), dan acuan dana darurat otomatis.
3. **Pengeluaran & Perhatian**: komposisi kategori, sinyal kenaikan, pola pembayaran rutin, dan kategori Lainnya.
4. **Analisis Cicilan**: kesimpulan singkat, estimasi kapasitas cicilan aman, input cicilan aktif, metode di `Cara hitung`.
5. **Saldo & Pergerakan**: saldo awal, masuk, keluar, saldo akhir, grafik saldo harian, dan rincian harian yang dapat dibuka.

## User Flow

1. Anggota APPROVED membuka `/transactions?view=ringkasan&month=YYYY-MM`.
2. Laporan memuat lima bagian dengan periode, cakupan, dan dompet yang sama seperti hari ini.
3. User membaca arus kas, lalu batas aman, komposisi pengeluaran, analisis cicilan, dan saldo.
4. User dapat mengisi cicilan aktif (opsional) untuk melihat sisa batas aman; nilai tidak disimpan.
5. User dapat membuka `Cara hitung` untuk membaca metode estimasi dan riwayat tiga bulan.
6. User dapat membuka rincian saldo harian pada bagian Saldo & Pergerakan.
7. Semua filter, deep link, dan print/PDF yang sudah ada tetap bekerja.

## Behavior Detail

### FI-1: Arus Kas

- Kondisi: laporan berhasil dimuat.
- Yang terjadi: bagian menampilkan pemasukan, pengeluaran, surplus (`pemasukan - pengeluaran`), dan
  perubahan pengeluaran terhadap periode sebelumnya dengan nominal dan persen bila pembanding ada.
  Rincian kategori pemasukan dan tautannya tetap ada sebagai disclosure ringkas di dalam bagian Arus Kas,
  bukan kartu peer keenam.
- Yang tidak boleh terjadi: transfer antar-dompet dihitung sebagai pemasukan atau pengeluaran;
  surplus dihitung dari daftar transaksi di client; angka pembanding dikarang saat tidak ada data.

### FI-2: Batas Aman

- Kondisi: laporan berhasil dimuat.
- Yang terjadi:
- Laju belanja: batas aman per hari dihitung dari `sisa anggaran / sisa hari`, hanya bila periode
  adalah bulan berjalan dan ada budget yang cocok untuk periode + cakupan itu. Rata-rata pengeluaran
  aktual per hari ditampilkan terpisah dan jelas berlabel aktual, bukan batas aman.
  Pengeluaran terpakai harus mengikuti Budget yang sudah ada: Bersama menghitung MONEY_OUT reguler
  ditambah transfer Bersama ke Pribadi; Pribadi hanya menghitung MONEY_OUT reguler milik pengguna.
  - Ketahanan saldo: `saldo akhir / rata-rata pengeluaran tiga bulan`; tampil sebagai bulan.
  - Dana darurat: target `3x` rata-rata pengeluaran tiga bulan untuk Pribadi dan `6x` untuk Bersama/Semua,
    ditampilkan sebagai cakupan saldo tercatat, bukan uang yang sudah disisihkan.
- Yang tidak boleh terjadi: rata-rata aktual dilabeli sebagai batas aman; batas aman ditampilkan untuk
  periode lampau, rentang kustom, filter dompet (cakupan lebih sempit dari budget), atau budget yang belum
  diatur; target atau runway ditampilkan saat tiga periode lengkap belum tersedia; nilai nol atau data
  karangan dipakai sebagai pengganti.

### FI-3: Pengeluaran & Perhatian

- Kondisi: laporan berhasil dimuat.
- Yang terjadi: komposisi kategori pengeluaran (nominal dan porsi), sinyal kenaikan kategori dengan
  dasar aktual (bulan lalu atau rata-rata tiga bulan), pola pembayaran rutin dari histori, dan
  kategori Lainnya beserta porsinya. Kategori yang nominal periode ini nol tetapi punya riwayat tetap
  dipakai untuk pembanding `Semua`, namun tidak ditampilkan di komposisi.
- Yang tidak boleh terjadi: ambang `Lainnya > 20%` atau `kenaikan >= 10%` dipakai sebagai aturan;
  kaki transfer masuk ke komposisi atau sinyal; representasi transfer di `ReportBreakdownDTO`
  dipakai sebagai sinyal kategori.

### FI-4: Analisis Cicilan

- Kondisi: laporan berhasil dimuat dan riwayat tiga bulan lengkap.
- Yang terjadi: kesimpulan singkat, estimasi batas aman dan batas toleransi cicilan baru, input
  cicilan aktif (opsional, read-only), dan metode lengkap di `Cara hitung` (termasuk riwayat tiga bulan).
- Paritas mockup v3.3: panel berjudul **Ringkasan analisis** dan, saat terlihat, menampilkan status
  **Analisis aktif** serta kontrol untuk menutupnya. Saat ditutup, konten panel disembunyikan dan
  kontrol untuk membukanya kembali tetap tersedia. Default saat panel pertama kali dipasang adalah
  terbuka; tutup/buka tidak mengubah angka, input cicilan, atau detail yang sudah dibuka.
  Visibilitas hanya state UI lokal: tidak disimpan ke browser/server dan tidak memerlukan request API
  atau perubahan DTO. Saat dicetak, panel tetap mengikuti kontrak print yang sudah ada, tidak
  bergantung pada state tutup/buka layar.
- Kriteria terima UI: (1) judul dan status persis seperti di atas; (2) kontrol tutup/buka bekerja
  dengan mouse, sentuhan, dan keyboard, memiliki label aksesibel, `aria-expanded` yang sesuai,
  fokus keyboard terlihat, serta target minimal 44×44 CSS px; (3) teks kontrol/status mencapai
  rasio kontras minimal 4.5:1 pada tema terang dan gelap; (4) buka kembali memulihkan isi dan nilai
  input sebelum ditutup; (5) reload/remount kembali ke kondisi terbuka tanpa menyimpan preferensi;
  (6) kondisi loading, error, kosong, dan riwayat belum lengkap tetap memakai state yang sudah
  ditetapkan pada FI-6 dan tidak membuat panel gagal tampak seolah aktif.
  Dasar UX: UI-UX Pro Max `Interaction / Focus States` (fokus terlihat) dan
  `Accessibility / Target Size (Minimum)` (ukuran target web; batas 44×44 adalah standar produk
  yang lebih ketat).
- Metode v3.3: batas aman = `min(30% rata-rata pemasukan - cicilan aktif, 50% surplus terendah tiga bulan)`;
  batas toleransi = `max(batas aman, min(35% rata-rata pemasukan - cicilan aktif, 60% surplus terendah))`.
  Uji ketahanan memakai `+10%` pengeluaran. Ini estimasi perencanaan, bukan keputusan kredit.
- Yang tidak boleh terjadi: input cicilan aktif disimpan atau mengubah transaksi; estimasi ditampilkan
  sebagai kebijakan kredit; riwayat tiga bulan yang tidak lengkap diisi dengan nol.

### FI-5: Saldo & Pergerakan

- Kondisi: laporan berhasil dimuat, termasuk periode tanpa transaksi.
- Yang terjadi: jejak saldo (awal, masuk, keluar, akhir) dengan baris transfer dan dompet baru sesuai
  aturan laporan yang ada; grafik saldo harian; rincian harian yang dapat dibuka berisi tanggal dan saldo akhir.
- Paritas mockup v3.3: `Jejak saldo` dan grafik `Saldo harian` berada di dalam **satu kartu yang sama**.
  Pada lebar 375 CSS px, keduanya tersusun vertikal; mulai breakpoint Tailwind `md` (768 CSS px),
  keduanya berdampingan dalam dua kolom. Uji reflow pada 375, 768, 1024, dan 1440 CSS px: isi tidak
  terpotong, bertumpuk, atau menyebabkan scroll horizontal halaman. Kartu tetap memakai token,
  tipografi, dan gaya FinDiary yang sudah ada.
- Kriteria terima data: nilai jejak saldo dan titik grafik harus tetap sama persis dengan DTO/server
  sebelum perubahan; invarian saldo, aturan transfer/cakupan, periode, dan rincian harian tidak berubah.
  Perubahan ini hanya menggabungkan presentasi, bukan agregasi atau rumus.
- Dasar UX: UI-UX Pro Max `Responsive / Mobile First` (mulai dari susunan mobile lalu tingkatkan
  dengan breakpoint); QA memverifikasi reflow pada keempat lebar yang disebutkan.
- Yang tidak boleh terjadi: invarian saldo berubah; angka grafik dihitung ulang di client; rincian
  harian menggantikan grafik.

### FI-6: State, akses, dan print

- Kondisi: memuat, gagal, kosong, riwayat tidak lengkap, atau sesi tidak APPROVED.
- Yang terjadi: skeleton, error dengan `Coba lagi`, empty state, dan pesan "riwayat belum lengkap" yang jujur;
  kontrol fokus dan target sentuh 44px; teks alternatif untuk grafik; print/PDF tetap memuat ringkasan
  dan rincian transaksi dengan angka yang sama.
- Yang tidak boleh terjadi: sebagian kartu tampil sementara bagian lain gagal; grafik tanpa padanan teks;
  tombol aktif tanpa kursor pointer atau tombol disabled menampilkan kursor pointer.

## Edge Case

- Tiga bulan lengkap tidak tersedia → runway, dana darurat, dan estimasi cicilan tampil tidak tersedia.
- Periode tanpa transaksi → komposisi kosong, surplus nol, grafik datar, rincian harian tetap dapat dibuka.
- Cakupan Pribadi tanpa dompet → perilaku laporan yang ada (422 / pilihan nonaktif).
- Transfer lintas cakupan → hanya sisi yang terlihat yang memengaruhi saldo; tidak masuk komposisi.
- Kategori `null` pada MONEY_IN/MONEY_OUT → ditampilkan sebagai `Tanpa kategori`, bukan sinyal Lainnya.
- Input cicilan aktif kosong atau tidak valid → dianggap nol, tidak disimpan.

## Constraint Bisnis

- Server adalah satu-satunya sumber angka uang; client tidak menjumlahkan baris.
- Batas periode Asia/Jakarta; cakupan Bersama dan Pribadi tidak pernah dicampur kecuali `Semua` yang memang gabungan.
- Budget dibaca read-only dari periode yang cocok; tidak ada penulisan budget atau perubahan siklus.
- Tanpa tabel, kolom, migrasi, atau dependency baru.
- Tanpa perubahan data transaksi; input cicilan aktif hanya state komponen.
- Paritas visual v3.3 hanya mengatur susunan/visibilitas komponen. Aturan bisnis dan aritmetika FI-1
  sampai FI-5 tetap berlaku tanpa perubahan.

## Asumsi dan Open Questions

- Brief menetapkan susunan mobile/desktop tetapi tidak menyebut breakpoint; dipilih breakpoint Tailwind
  `md` (768 CSS px) agar batasnya eksplisit dan bisa diuji.
- Panel dibuka setiap kali pertama dipasang; preferensi tutup tidak bertahan setelah reload/remount.
  Toggle hanya menyembunyikan tampilan, sehingga nilai input dan disclosure tetap ada selama panel
  yang sama masih terpasang.
- Agar tidak mengubah print/PDF yang berjalan, panel tetap tercetak saat ditutup di layar. Ini asumsi
  kompatibilitas, bukan detail mockup yang terverifikasi.
- File mockup `financial-intelligence-preview/index.html` yang dirujuk tidak tersedia di checkout ini;
  kriteria di atas memakai rincian mockup yang disampaikan pada brief. Tidak ada konflik bisnis baru
  yang ditemukan; dokumentasi lama yang masih memisahkan kartu adalah konflik tata letak, bukan aturan
  hitung.

## Out of Scope

- Ambang `Lainnya > 20%` dan `kenaikan >= 10%` sebagai aturan produk.
- Fitur pembersihan kategori tanpa kategori.
- Kebijakan kredit, persetujuan pinjaman, atau penyimpanan data cicilan.
- Item navigasi baru atau route laporan baru.
