# Spec: Interaktivitas Taktil & Micro-interactions Ringan Lintas Aplikasi

**Status:** Draft, menunggu review dan persetujuan Product Owner / PM  
**Tanggal:** 2026-12-16  
**PRD:** Pengalaman UI, aksesibilitas, dan interaktivitas lintas fitur (`docs/PRD.md`)  
**Design source:** `docs/revamp/docs/DESIGN_SYSTEM.md` §9 (Motion and Tactile Interactivity)  
**ADR terkait:** `docs/adr/ADR-011-lightweight-motion-architecture.md`

## Overview

Fitur ini menghadirkan pengalaman interaksi taktil berbasis fisika pegas (*spring physics*) dan *touch gesture* yang seragam di seluruh halaman Financial Diary (`/home`, `/transactions`, `/budget`, `/wallet`, `/assets`, `/gold`, `/family`, `/profile`, serta `/login` dan `/signup`), terinspirasi dari responsivitas aplikasi finansial *native* kelas atas namun tetap **sangat ringan** di ponsel kelas menengah, PWA, dan APK Android (TWA).

Seluruh peningkatan bekerja pada lapisan presentasi dan interaksi tanpa mengubah aturan bisnis keuangan, presisi `NUMERIC(18,2)`, pemisahan saldo Bersama vs Pribadi, autentikasi/approval keluarga, maupun mekanisme *soft delete* yang sudah berlaku.

## User Flow

1. Pengguna membuka halaman mana pun di aplikasi; angka keuangan langsung tampil akurat dari data server tanpa animasi naik dari `Rp 0`, dan konten halaman masuk dengan transisi cepat (`180 ms`) yang tidak pernah menahan klik.
2. Saat pengguna berpindah menu di `BottomNav` atau `FloatingNavbar`, indikator menu aktif meluncur mengikuti pegas ke menu tujuan, disertai getar haptic tipis pada perangkat Android yang mendukung.
3. Saat pengguna menekan atau menggeser jari pada *segmented control* / tab filter di halaman mana pun, kapsul aktif (*Liquid Pill*) sedikit membesar (*press swell*) dan meluncur mulus ke pilihan baru; nominal ringkasan dan grafik di bawahnya langsung bergulir dan bertransisi secara halus.
4. Saat pengguna menggeser jari melintasi grafik pengeluaran harian atau pergerakan saldo, garis penunjuk mengikuti jari secara *real-time* dan angka nominal hari terpilih bergulir mulus.
5. Saat pengguna membuka *bottom sheet* (tambah transaksi, pilih dompet, filter laporan, kelola profil, aset emas), sheet dapat ditutup dengan tarikan jari ke bawah di mobile. Jika formulir sudah berisi ketikan yang belum disimpan atau sedang memproses simpan, tarikan ke bawah ditahan oleh efek *rubber-band* dan memantul kembali agar data tidak hilang tanpa sengaja.
6. Saat pengguna memindai foto struk atau sertifikat/nota emas, pratinjau foto menampilkan sapuan garis pindai (*emerald scan beam*) yang ringan, lalu kolom hasil bacaan AI muncul secara bertahap (*staggered*) di formulir tinjauan untuk dikonfirmasi pengguna.
7. Saat pengguna menghapus transaksi, target tabungan, atau aset emas, baris tersebut menyusut keluar dengan mulus dan `UndoToast` muncul bersama indikator hitung mundur 5 detik yang juga dapat digeser untuk ditutup.

## Behavior Detail

### AC-TACT-1: Unifikasi & Efek Liquid Pill pada `SegmentedControl`

- **Kondisi:** pengguna berinteraksi (tap, tahan, geser jari horizontal, atau tombol keyboard `ArrowLeft`/`ArrowRight`/`Home`/`End`) pada kontrol pilihan bertab/kapsul di seluruh aplikasi (`Masuk | Buat akun` di `/login`, `Semua | Bersama | Pribadi` di Beranda dan Laporan, `Manual | Scan struk` dan tipe `Pengeluaran | Pemasukan | Transfer` di tambah transaksi, filter periode/tipe di Aktivitas, siklus & cakupan di Budget, tab Aset, serta pilihan Tema di Profil).
- **Yang terjadi:** satu komponen bersama `SegmentedControl` menampilkan kapsul indikator aktif yang meluncur mulus antar-opsi menggunakan fisika pegas, membesar halus (`press swell`) saat ditekan/ditahan, mendukung geseran jari horizontal melintasi opsi tanpa melepas sentuhan, menjaga tinggi sentuh minimal `44px`, dan mempertahankan atribut `role="tablist"` / `aria-selected` beserta *roving tabindex*.
- **Yang tidak boleh terjadi:** kapsul patah saat pengguna mengganti pilihan dengan cepat di tengah animasi, opsi `disabled` ikut terpilih saat digeser jari, atau masih tersisa tab kapsul sejenis yang berganti latar secara kasar tanpa perilaku yang seragam.

### AC-TACT-2: Physics Bottom Sheet (`MotionSheet`) & Proteksi Form Kotor

- **Kondisi:** pengguna membuka, menarik ke bawah, menekan `Escape`, atau mengetuk area luar (*backdrop*) pada salah satu dari 18+ *bottom sheet* / dialog di aplikasi.
- **Yang terjadi:**
  - Di layar mobile (`< 640px`), sheet muncul dari bawah dengan bilah pegangan (*drag handle*) di bagian atas dan mengikuti tarikan jari vertikal 1:1 tanpa memicu *pull-to-refresh* browser.
  - Pada sheet baca/filter/pemilih atau formulir yang masih bersih, ayunan cepat (*downward flick*) atau tarikan melewati ambang batas langsung menutup sheet dengan mulus.
  - Pada sheet formulir yang sudah memiliki perubahan belum tersimpan (*dirty state*) atau sedang mengirim data (`isLoading`), tarikan jari ke bawah mendapatkan tahanan *rubber-band* dan memantul kembali ke posisi terbuka sehingga ketikan pengguna terlindungi.
  - Di layar desktop (`>= 640px`), dialog tampil terpusat dengan animasi *spring scale-fade* tanpa drag vertikal.
  - Pada *nested sheet* (misalnya `AddTransactionSheet` membuka `WalletPickerSheet` lalu `WalletFormSheet` lalu `BankPickerSheet`), `Escape` maupun *swipe-to-dismiss* hanya menutup satu layer paling atas dan mengembalikan fokus keyboard ke pemicunya.
- **Yang tidak boleh terjadi:** ketikan nominal/catatan pengguna hilang hanya karena tersenggol geser ke bawah, `Escape` menutup dua sheet bertumpuk sekaligus, atau fokus keyboard keluar dari dialog aktif.

### AC-TACT-3: Angka Keuangan Bergulir (`AnimatedAmount`) & Blur-Morph Privasi Saldo

- **Kondisi:** halaman pertama kali dimuat, pengguna mengubah filter cakupan/periode/bulan, menggeser titik hari pada grafik, menambah/menghapus/memulihkan data, atau menekan tombol Mata (`Eye` / `EyeOff`) pada saldo Beranda maupun portofolio Emas.
- **Yang terjadi:**
  - Saat halaman pertama kali dirender, seluruh angka tampil langsung sesuai nilai server (tidak beranimasi naik dari `Rp 0`).
  - Saat nilai berubah karena aksi pengguna di halaman tersebut, nominal utama dan kartu ringkasan (Saldo Bersama, Saldo Pribadi, saldo `WalletCard`, total pemasukan/pengeluaran bulanan, sisa/terpakai Budget, ringkasan Emas, dan pembacaan hari aktif grafik) bergulir halus per digit dengan `font-variant-numeric: tabular-nums` dan format Rupiah Indonesia (`3.000,12` / tanpa pembulatan palsu).
  - Saat tombol sembunyikan/tampilkan nominal ditekan, teks nominal dan masker privasi (`••••••`) bertukar tempat dengan transisi *blur-morph* singkat (`~180 ms`).
  - Nominal pada baris daftar transaksi panjang (`TransactionRow`) tetap dirender statis cepat tanpa komponen mesin digit per baris.
- **Yang tidak boleh terjadi:** halaman sempat menampilkan `Rp 0` palsu sebelum saldo asli, tinggi baris bergeser (*layout shift*) saat digit berputar, atau angka bergulir mengubah nilai presisi dari DTO server.

### AC-TACT-4: Visualisasi Data Interaktif (Touch-Scrubbing Grafik, Donut Highlight, & Progress Morph)

- **Kondisi:** pengguna menyentuh/menggeser jari di area grafik `MonthlySummaryCard` (Beranda) atau `BalanceMovementChart` (Laporan), mengetuk/mengarahkan kursor ke kategori `CategoryDonutChart`, atau melihat perubahan progres di `GoalsSummaryCard` dan `FinnyTipCard`.
- **Yang terjadi:**
  - Menggeser jari secara horizontal di permukaan grafik langsung memindahkan indikator hari aktif dan memperbarui label tanggal serta nominal hari tersebut secara mulus tanpa lag, sambil tetap menyediakan kontrol keyboard/aksesibilitas.
  - Mengetuk atau mengarahkan kursor pada irisan maupun baris legenda `CategoryDonutChart` menonjolkan kategori terpilih dan menampilkan persentase/nominalnya dengan jelas; mengetuk ulang mengembalikan tampilan normal.
  - Batang grafik dan bilah progres anggaran/target tabungan bertransisi mulus saat cakupan atau data diperbarui.
- **Yang tidak boleh terjadi:** geseran horizontal grafik merusak scroll halaman vertikal ketika pengguna memang menggulir layar secara vertikal, atau status interaktif grafik merusak tata letak cetak PDF (`@media print`).

### AC-TACT-5: Umpan Balik Taktil pada Alur AI Scan (OCR Struk & Emas)

- **Kondisi:** pengguna mengunggah atau memotret struk di `ReceiptScanner` maupun sertifikat/nota emas di `GoldAssetModal`, lalu menunggu hasil pembacaan Gemini hingga masuk ke formulir tinjauan.
- **Yang terjadi:** selama status pemrosesan berlangsung, pratinjau gambar menampilkan efek sapuan garis pindai (*emerald scan beam*) berbasis komposit GPU yang halus; begitu hasil diterima, animasi pindai berhenti total dan field hasil ekstraksi pada formulir review muncul berurutan (*staggered reveal* cepat) dengan penanda jelas bila ada field ber-confidence rendah.
- **Yang tidak boleh terjadi:** animasi pindai tetap berjalan di latar belakang setelah hasil keluar/gagal, atau hasil OCR langsung tersimpan otomatis tanpa konfirmasi pengguna.

### AC-TACT-6: Kartu Dompet Berwarna Khas Institusi (`WalletCard`) & Umpan Balik Tekan

- **Kondisi:** kartu dompet dirender di halaman `/wallet` atau komponen ringkasan dompet, serta pengguna menekan tombol/kartu interaktif di aplikasi.
- **Yang terjadi:**
  - `WalletCard` memetakan nama institusi bank/e-wallet populer di Indonesia ke tema gradien gelap yang khas dan kontras (memenuhi WCAG AA untuk seluruh teks putih di atasnya), dengan fallback ke gradien hijau/teal FinDiary untuk dompet tanpa institusi atau institusi kustom yang tidak terpetakan.
  - Kartu tetap menggunakan monogram inisial teks generik dan lencana cakupan `Bersama` / `Pribadi` yang jelas.
  - Tombol (`Button`) dan kartu interaktif memberikan respons tekan taktil (`scale` halus saat ditekan dan kembali pegas saat dilepas).
- **Yang tidak boleh terjadi:** menampilkan logo resmi milik bank, nomor kartu, masa berlaku, CVV, atau klaim seolah akun terhubung otomatis ke sistem perbankan, maupun menurunkan rasio kontras teks saldo di bawah standar WCAG AA.

### AC-TACT-7: Transisi Daftar Item (`TransactionList`, `Goals`, `Gold`) & `UndoToast` Hitung Mundur

- **Kondisi:** pengguna menambah item baru, melakukan *soft delete*, atau menekan `Urungkan` pada `UndoToast` di daftar transaksi, target tabungan, atau aset emas.
- **Yang terjadi:**
  - Hanya item yang baru masuk, dihapus, atau dipulihkan yang beranimasi tumbuh/menyusut secara halus, sementara baris lain yang diam tidak dibebani kalkulasi ulang layout berat.
  - Penghapusan tetap hanya bisa dipicu dari tombol aksi eksplisit (tanpa *swipe-left-to-delete* pada baris daftar agar pengguna tidak salah hapus saat menggulir layar).
  - `UndoToast` muncul dengan pegas lembut, menampilkan indikator progres hitung mundur 5 detik secara visual, dan mendukung geser (*swipe*) untuk menutup pemberitahuan (tanpa membatalkan *soft delete* yang sudah tersimpan di server kecuali tombol `Urungkan` ditekan).
- **Yang tidak boleh terjadi:** penghapusan tertunda di sisi client (server wajib tetap melakukan *soft delete* seketika sesuai `ADR-005`), atau daftar panjang terasa patah-patah saat di-scroll.

### AC-TACT-8: Navigasi Utama, Transisi Konten Halaman, & Haptic Ringan

- **Kondisi:** pengguna berpindah antar-route utama lewat `BottomNav` (mobile, termasuk menu `Lainnya` dan tombol `+ Tambah`) atau `FloatingNavbar` (tablet/desktop).
- **Yang terjadi:**
  - Kapsul penanda menu aktif pada `BottomNav` dan `FloatingNavbar` meluncur mulus ke menu tujuan.
  - Menu popup `Lainnya` pada mobile membuka dan menutup dengan animasi *spring* terarah dari tombol pemicunya, serta tombol `+ Tambah` memiliki respons tekan pegas.
  - Area konten halaman masuk dengan transisi *fade-rise* cepat (`~180 ms`) yang tetap mengizinkan klik/scroll seketika (*non-blocking*).
  - Pada perangkat Android (Chrome / PWA / APK TWA) yang mendukung Web Vibration API dan tidak mengaktifkan *reduced motion*, interaksi taktil utama (geser kapsul opsi, capai batas *snap* sheet, sukses simpan) memberikan getar mikro opsional (`<= 10 ms`) yang gagal-diam (*no-op*) di iOS/desktop.
- **Yang tidak boleh terjadi:** transisi halaman menahan input klik pengguna, memicu kedipan navigasi, atau `navigator.vibrate` melempar error pada browser yang tidak mendukungnya.

### AC-TACT-9: Anggaran Performa Ringan, `prefers-reduced-motion`, & Keutuhan Cetak PDF

- **Kondisi:** aplikasi dibangun untuk production (`bun run build`), dijalankan pada jaringan/perangkat mobile terbatas, diakses dengan preferensi OS `Reduce Motion`, atau dicetak ke PDF (`window.print()`).
- **Yang terjadi:**
  - Tambahan *First-Load JS* sinkron pada route utama tidak melebihi **+8 KB gzipped**, dan total chunk asinkron motion + angka tidak melebihi **32 KB gzipped** (`ADR-011`).
  - Saat halaman dalam kondisi diam (*idle*), tidak ada loop animasi JS/CSS yang menguras CPU/baterai.
  - Saat `prefers-reduced-motion: reduce` aktif, seluruh pegas, luncuran kapsul, putaran angka, sapuan pindai, reaksi maskot, dan getar haptic otomatis disederhanakan menjadi perubahan instan atau *fade* sangat singkat tanpa gerakan spasial.
  - Saat mencetak laporan (`@media print`), seluruh grafik, kartu, dan ringkasan merender nilai akhir statis secara utuh tanpa terpotong frame pertengahan animasi.
- **Yang tidak boleh terjadi:** pembengkakan bundle utama yang memperlambat waktu buka awal aplikasi, *frame drop* akibat `backdrop-blur` layar penuh di overlay mobile, atau laporan PDF tercetak buram/kosong karena elemen sedang dalam transisi `opacity: 0`.

### AC-TACT-10: Revamp Multi-Sisi & Interaktivitas Kontekstual Maskot Finny (`FinnyMascot`)

- **Kondisi:** komponen maskot `FinnyMascot` ditampilkan pada momen kontekstual terpilih di aplikasi (`FinnyTipCard` di Beranda, progres/pencapaian target & insight di Budget/Goals, kartu pindai AI di `ReceiptScanner` & Emas, `EmptyState` data utama kosong, serta layar `/waiting-for-approval`).
- **Yang terjadi:**
  - `FinnyMascot` di-revamp dari SVG placeholder datar menjadi **Inline Layered SVG Rig** ringan (`~4 KB` gzipped, 0 request gambar eksternal) yang setia pada konsep karakter asli `public/finny-mascot-mockup.png` (kerudung tunas hijau sage lembut, wajah krem hangat, dua daun berurat asimetris, tangan & koin emas `Rp`).
  - Mendukung beberapa sudut pandang anatomis (`front`, `threeQuarterLeft` menoleh ke angka di kiri kartu, `threeQuarterRight` melambai menyambut, `side` profil samping untuk pindai AI, `peeking` mengintip di bibir kartu untuk Empty State/ruang tunggu, dan `back`) serta 4 ekspresi fungsional (`cheerful`, `mindful`, `celebrate`, `scanning`).
  - Mengetuk Finny memicu *micro-interaction* pegas satu siklus (goyangan daun & kedip mata) tanpa animasi *infinite loop* saat layar diam.
- **Yang tidak boleh terjadi:** memuat file Lottie/PNG berat ratusan KB, menampilkan maskot pada baris tabel transaksi padat atau pada state *error* serius, maupun menggunakan bahasa menghakimi saat status budget `mindful`.

## Edge Case

- **Interupsi cepat beruntun:** pengguna mengetuk tab A -> B -> C atau membuka-tutup sheet berulang sebelum animasi selesai -> pegas wajib langsung berbelok dari posisi terkini tanpa melompat ke titik awal dan tanpa meninggalkan sheet macet di status `closing`.
- **Keyboard virtual ponsel terbuka di dalam `MotionSheet`:** saat fokus berada di input teks/nominal dan keyboard virtual naik -> *drag-to-dismiss* hanya aktif dari area header/*drag handle* atau saat kontainer scroll berada di posisi paling atas (`scrollTop === 0`) dan target sentuhan bukan elemen input aktif, sehingga menggeser kursor teks atau menggulir form panjang tidak ikut menarik sheet turun.
- **Daftar transaksi sangat panjang (50–200+ baris setelah *Load More*):** baris yang tidak berubah tetap berupa elemen DOM biasa tanpa listener layout pegas per baris agar scroll tetap 60 fps.
- **Nilai Rupiah sangat besar (hingga ratusan miliar / desimal `,12`):** `AnimatedAmount` tetap menghormati aturan penyesuaian ukuran font (`longBalance` / `longAmount`) dan pemisahan ribuan/desimal Indonesia tanpa memotong digit.
- **Nama institusi tidak dikenal atau kustom milik anggota keluarga lain:** pemetaan warna `WalletCard` bersifat deterministik dan aman; bila tidak cocok dengan kata kunci bank/e-wallet populer, kartu otomatis memakai palet hijau/teal FinDiary yang kontrasnya terjamin.
- **Browser iOS Safari / Desktop tanpa `navigator.vibrate`:** helper haptic memeriksa keberadaan fungsi dan preferensi *reduced motion* terlebih dahulu sebelum memanggilnya di dalam *user gesture handler*.

## Constraint Bisnis

- Tidak ada perubahan schema database, endpoint API, struktur DTO keuangan, perhitungan saldo/laporan, maupun aturan hak akses household (`OWNER` / `MEMBER` / `PENDING`).
- Saldo Bersama dan Saldo Pribadi tetap tidak pernah dijumlahkan menjadi satu angka gabungan.
- *Soft delete* tetap dieksekusi langsung ke server saat tombol hapus dikonfirmasi; `UndoToast` memanggil endpoint restore yang sudah ada.
- Hasil AI OCR struk dan emas tetap wajib melalui tinjauan dan konfirmasi manual pengguna.
- Seluruh teks UI mematuhi aturan Antislop proyek (tanpa tanda *em dash*, tanpa klaim palsu, kontras minimal WCAG AA pada tema Terang maupun Gelap).

## Out of Scope

- Layar *Interactive Bento Onboarding* baru (`/welcome` dengan dinding kartu miring bergerak seperti video pembuka Artha Tracker) -> dapat dikerjakan pada inisiatif/branch terpisah setelah fondasi primitif taktil ini rilis.
- Fitur multi-bahasa (`Bahasa Indonesia <-> English`) di seluruh aplikasi.
- Gesture *swipe-to-delete* pada baris daftar transaksi/target/emas.
- Penggantian laporan PDF browser/jsPDF yang sudah ada atau penambahan endpoint backend baru.

## Review Gates

- **Product Owner / PM:** meninjau dan menyetujui `docs/spec/feat-tactile-interactivity.md`, `docs/adr/ADR-011-lightweight-motion-architecture.md`, pembaruan `docs/revamp/docs/DESIGN_SYSTEM.md` §9, serta `docs/dev-plan/feat-tactile-interactivity.md` sebelum penulisan kode dimulai.
- **Developer:** mengukur ukuran chunk `bun run build` sebelum dan sesudah implementasi untuk membuktikan kepatuhan terhadap anggaran performa `ADR-011`.
- **QA:** memverifikasi `AC-TACT-1` s.d. `AC-TACT-9` pada tema Terang & Gelap, viewport mobile (`390px`) & desktop (`1280px+`), mode `prefers-reduced-motion: reduce`, dan ekspor cetak PDF sebelum persetujuan rilis.
