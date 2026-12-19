# Dev Plan: Interaktivitas Taktil & Micro-interactions Ringan Lintas Aplikasi

**Status:** Draft, menunggu review dan persetujuan Product Owner / PM sebelum penulisan kode  
**Tanggal:** 2026-12-16  
**Engineer:** Antigravity  
**Estimasi:** 4 fase modular (Primitif Inti -> Sheet & Navigasi -> Angka, Grafik & AI Scan -> Kartu Dompet, List & QA Bundle)

## Referensi

- Spec: `docs/spec/feat-tactile-interactivity.md` (`AC-TACT-1` .. `AC-TACT-10`)
- Design system: `docs/revamp/docs/DESIGN_SYSTEM.md` §9 (Motion and Tactile Interactivity)
- ADR terkait: `docs/adr/ADR-011-lightweight-motion-architecture.md`, `ADR-005` (Soft Delete), `ADR-007` (Free-Tier Deployment)
- Baseline performa: `docs/dev-plan/performance-optimization-plan.md`
- Project rules: `AGENTS.md` §4, §5, §6, §7, §9.1

## Ringkasan Teknis

Implementasi menerapkan arsitektur motion hibrida tiga lapis sesuai `ADR-011` agar seluruh halaman aplikasi memiliki interaksi taktil setara aplikasi *native* namun tetap sangat ringan:
1. **CSS GPU Compositor (`app/globals.css`, 0 KB JS):** menangani *micro-press* tombol/kartu, animasi masuk konten halaman (`180 ms`), garis pindai (*scan beam*) OCR/emas, bar hitung mundur 5 detik `UndoToast`, serta transisi bilah progres.
2. **Async `<LazyMotion strict>` (`motion/react` `m.*`):** fitur `domMax` di-*import* secara dinamis setelah *first paint* sehingga tambahan *First-Load JS* sinkron terjaga `<= +8 KB` gzipped. Digunakan khusus untuk `SegmentedControl` (*Liquid Pill* + geser jari horizontal), `MotionSheet` (*swipe-to-dismiss* + tahanan *rubber-band* form kotor di atas `useDialogFocusTrap`), kapsul menu aktif `BottomNav`/`FloatingNavbar`, dan keluar-masuk item daftar yang berubah.
3. **`@number-flow/react` (`AnimatedAmount`):** merender nilai server secara statis pada *paint* pertama (tanpa animasi dari `Rp 0`), lalu menggulir digit dengan `tabular-nums` hanya saat nilai berubah di sisi client, dilengkapi transisi *blur-morph* singkat untuk tombol privasi saldo (`Eye` / `EyeOff`).

## Schema Database & Backend API

- **Tidak ada perubahan database, Prisma schema, migrasi, maupun Route Handler API.**
- Seluruh perubahan berada pada layer UI client/shared (`app/`, `components/`, `hooks/`, `lib/`).

## Strategi Menjaga Aplikasi Tetap Ringan (Performance Engineering)

1. **Pengukuran Baseline vs Post-Build (`bun run build`):**
   - Catat ukuran chunk `.next/static/chunks/` sebelum memasang dependency, lalu bandingkan kembali setelah seluruh fase selesai untuk memastikan tambahan *First-Load JS* sinkron `<= +8 KB` gzipped dan chunk asinkron motion + angka `<= 32 KB` gzipped.
2. **Strict `LazyMotion` Boundary (`components/providers/MotionProvider.tsx`):**
   - Dipasang satu kali di `app/layout.tsx` menggunakan `<LazyMotion features={loadMotionFeatures} strict>` + `<MotionConfig reducedMotion="user">`, dengan `const loadMotionFeatures = () => import("@/lib/motion-features").then((mod) => mod.default)`.
   - Semua komponen wajib mengimpor `m` dari `motion/react` (bukan `motion`), sehingga bundler tidak pernah menarik runtime `domMax` ke chunk sinkron awal.
3. **Zero Per-Frame React Re-renders pada Gesture:**
   - `MotionSheet` melacak posisi drag jari melalui `useMotionValue(0)` langsung pada `transform` DOM tanpa memicu `useState` selama jari bergerak.
   - *Touch-scrubbing* pada `SegmentedControl`, `MonthlySummaryCard`, dan `BalanceMovementChart` menghitung indeks bucket di dalam `requestAnimationFrame` dan hanya memanggil `setState` ketika indeks aktif benar-benar berpindah ke opsi/hari yang berbeda.
4. **Anti-Jank pada Daftar Panjang & Overlay Mobile:**
   - Baris `TransactionRow` yang tidak berubah tetap berupa elemen `<li>` biasa (tanpa prop `layout` global yang memicu `getBoundingClientRect()` massal pada 50–200 baris).
   - Overlay `MotionSheet` menggunakan `bg-scrim/45` tanpa `backdrop-blur` layar penuh agar GPU ponsel Android kelas menengah stabil di 60 fps.
   - Deduplikasi client cache ringan untuk profil `/api/auth/me` di `lib/client-profile.ts` sehingga `BottomNav`, `FloatingNavbar`, dan `DashboardView` tidak menembakkan 2–3 request identik setiap berpindah halaman.

## Interface & Contract Komponen Baru / Diperbarui

### 1. `components/providers/MotionProvider.tsx` & `lib/motion-features.ts` & `lib/haptics.ts`

- `MotionProvider({ children })`: membungkus aplikasi dengan `<LazyMotion features={loadMotionFeatures} strict>` dan `<MotionConfig reducedMotion="user">`.
- `triggerHaptic(durationMs = 8)`: memeriksa `prefers-reduced-motion` dan keberadaan `navigator.vibrate`; memanggil `navigator.vibrate(durationMs)` di dalam `try/catch` tanpa melempar error di iOS/desktop.

### 2. `components/ui/SegmentedControl.tsx` (`AC-TACT-1`)

- Mempertahankan prop kontrak yang sudah ada (`label`, `value`, `options`, `onChange`, `className`, `variant?: "default" | "navy"`) ditambah opsional `size?: "sm" | "md"` dan `fullWidth?: boolean` agar dapat menggantikan seluruh variasi tab kapsul inline di aplikasi.
- Menyediakan kapsul latar `<m.span layoutId={pillId} />` (`spring-snappy`), *press swell* (`scale: 1.03` + bayangan halus saat pointer ditahan), serta pelacakan `onPointerDown` / `onPointerMove` horizontal (`touch-action: pan-y`) yang memilih opsi aktif non-disabled di bawah jari + `triggerHaptic(6)` saat berpindah opsi.
- **Target konsolidasi:**
  - `components/assets/AssetsPageView.tsx`, `components/dashboard/BudgetView.tsx`, `components/profile/ThemeControl.tsx` (otomatis ter-upgrade)
  - `app/(auth)/login/LoginForm.tsx` (`Masuk | Buat akun`)
  - `components/dashboard/MonthlySummaryCard.tsx` (`Semua | Bersama | Pribadi`)
  - `components/transactions/AddTransactionSheet.tsx` (`Isi manual | Scan struk`)
  - `components/transactions/ManualEntryForm.tsx` (`Pengeluaran | Pemasukan | Transfer`)
  - `components/transactions/ActivityView.tsx` (tab tampilan/filter kapsul yang sesuai semantik `tablist`)
  - `components/reports/MonthlyReport.tsx` (pilihan cakupan/periode di sheet filter)

### 3. `components/ui/MotionSheet.tsx` (`AC-TACT-2`)

- **Props utama:**
  ```ts
  export interface MotionSheetProps {
    open: boolean;
    onClose: () => void;
    /** Jika true, tarikan jari ke bawah ditahan rubber-band & memantul kembali. */
    dirty?: boolean;
    /** Jika true, blokir tutup via backdrop/Escape/swipe selama request berjalan. */
    busy?: boolean;
    ariaLabelledBy?: string;
    ariaDescribedBy?: string;
    ariaLabel?: string;
    zIndexClassName?: string;
    panelClassName?: string;
    children: React.ReactNode | ((helpers: { requestClose: () => void }) => React.ReactNode);
  }
  ```
- Mengintegrasikan `useDialogFocusTrap` yang sudah ada agar tumpukan *nested sheet* (`AddTransactionSheet` -> `WalletPickerSheet` -> `WalletFormSheet` -> `BankPickerSheet`) tetap mengupas satu layer teratas saat `Escape` ditekan.
- Di mobile (`< 640px`): menampilkan *drag handle* di atas panel, `overscroll-behavior-y: contain`, mengizinkan drag vertikal dari *drag handle*/header atau saat kontainer scroll berada di `scrollTop <= 0` (dan bukan dari dalam `<input>`/`<textarea>`). Jika `dirty || busy`, geser ke bawah diberi tahanan elastis tinggi (`0.14`) dan selalu *snap back* ke `y = 0`; jika bersih, `velocity.y > 450` atau `offset.y > 110` menutup sheet.
- Di desktop (`>= 640px`): menonaktifkan drag vertikal dan memakai transisi `scale(0.97 -> 1)` + `opacity`.
- **Target migrasi (18+ sheet/modal):**
  - Transaksi & Impor: `AddTransactionSheet`, `TransactionDetailSheet`, sheet filter di `ActivityView`, `StatementImportSheet`
  - Dompet & Institusi: `WalletDetailSheet`, `WalletFormSheet`, `WalletManageSheet`, `WalletPickerSheet`, `BankPickerSheet`, `InstitutionQuickAddSheet`
  - Budget, Goal & Laporan: `GoalDetailSheet`, dialog/sheet di `GoalsSection` & `BudgetView`, sheet filter di `MonthlyReport`
  - Emas: `GoldAssetModal`, `GoldAssetDetailModal`, `GoldFilterSheet`
  - Profil, Keluarga & Umum: `ProfileSheet`, `EditNameSheet`, `EditAvatarSheet`, `ChangePasswordSheet`, dialog edit nama rumah tangga di `FamilyView`, `ConfirmActionDialog`

### 4. `components/ui/AnimatedAmount.tsx` (`AC-TACT-3`)

- **Props utama:**
  ```ts
  export interface AnimatedAmountProps {
    amountMinor: number;
    signed?: boolean;
    visible?: boolean;
    maskedText?: string;
    className?: string;
  }
  ```
- Pada render pertama (`hasMountedRef === false`), merender string hasil `formatIDR` / `formatSignedIDR` murni agar identik dengan SSR, bebas kedipan `Rp 0`, dan 0 CLS. Setelah mount, perubahan `amountMinor` dianimasikan oleh `NumberFlow` dengan locale `id-ID` dan `tabular-nums`.
- Ketika `visible` berubah (`true <-> false`), melakukan *crossfade* + `blur-[3px]` singkat (`180 ms`) antara nominal dan `maskedText` (`"••••••"`).
- **Target pemakaian:** `BalanceHero`, `WalletCard`, `MonthlySummaryCard`, `ActivityMonthSummaryCard`, `MonthlyReport` (kartu ringkasan & pembacaan titik grafik), `BudgetView` / `FinnyTipCard`, `GoalsSummaryCard`, dan ringkasan portofolio `GoldPageView`. (`TransactionRow` sengaja tidak memakai `AnimatedAmount`).

### 5. Visualisasi Data Interaktif & AI Scan (`AC-TACT-4`, `AC-TACT-5`)

- `MonthlySummaryCard.tsx` & `BalanceMovementChart.tsx`: menambahkan handler `onPointerDown` / `onPointerMove` pada kanvas grafik (`touch-action: pan-y`) untuk *touch-scrubbing* langsung lintas hari, dengan garis kursor pegas dan pembacaan `AnimatedAmount`, sambil mempertahankan slider/tombol aksesibel untuk keyboard dan mereset state hover pada `@media print`.
- `CategoryDonutChart.tsx`: menambahkan `activeIndex` saat irisan atau item legenda diketuk/di-hover; menampilkan persentase & label kategori terpilih di tengah cincin donut dan mempertegas ketebalan irisan aktif (`strokeWidth: 20` vs `17`), dinonaktifkan otomatis pada `@media print`.
- `GoalsSummaryCard.tsx` & `FinnyTipCard.tsx`: mengganti perubahan lebar bilah progres kasar dengan transisi halus `ease-out-quint` dan memberikan reaksi ekspresi halus pada `FinnyMascot` sesuai status kesehatan budget.
- `ReceiptScanner.tsx` (`ScanningCard`) & `GoldAssetModal.tsx`: menambahkan overlay garis pindai `@keyframes scan-beam` (`transform: translate3d(0, ..., 0)`) di atas thumbnail struk/emas selama memproses, serta *staggered entrance* cepat (`35 ms` per field) ketika formulir review tampil.

### 6. Tema Institusi `WalletCard`, Animasi List, `UndoToast`, & Navigasi (`AC-TACT-6`, `AC-TACT-7`, `AC-TACT-8`)

- `lib/wallet-themes.ts` + `components/wallets/WalletCard.tsx`: fungsi murni `resolveWalletCardTheme(institutionName, scope)` yang memetakan kata kunci bank/e-wallet Indonesia (BCA/BRI biru tua, Mandiri navy-emas, BNI teal-oranye gelap, SeaBank/ShopeePay koral-cokelat hangat, OVO ungu tua, GoPay/BSI zamrud, Jago/Permata plum-slate, DANA/blu biru langit gelap, fallback hijau Bersama / teal Pribadi) dengan kontras teks putih `>= 4.5:1` (WCAG AA), tetap memakai monogram huruf tanpa logo bank, ditambah efek tekan `active:scale-[0.985]`.
- `TransactionList.tsx`, `GoalsSection.tsx`, `GoldPageView.tsx`: membungkus penambahan/penghapusan/pemulihan item dengan `AnimatePresence initial={false}` ringan tanpa gesture *swipe-to-delete*.
- `UndoToast.tsx`: muncul dengan `spring-sheet`, mendukung geser horizontal/bawah untuk menutup toast, dan menampilkan bilah hitung mundur 5 detik berbasis CSS `transform: scaleX(1 -> 0)`.
- `BottomNav.tsx`, `FloatingNavbar.tsx`, `AppShell.tsx`: kapsul indikator menu aktif meluncur (`layoutId`), popup `Lainnya` beranimasi `spring-sheet`, FAB `+ Tambah` memiliki efek tekan pegas, konten `AppShell` memakai CSS `@keyframes page-enter` (`180 ms`, `pointer-events: auto`), dan fetch profil `/api/auth/me` dibagi lewat satu cache memori ringan `lib/client-profile.ts`.

### 7. Multi-Sisi & Kontekstual `FinnyMascot` (`AC-TACT-10`)

- **Props utama (`components/brand/FinnyMascot.tsx`):**
  ```ts
  export type FinnyAngle =
    | "front"
    | "threeQuarterLeft"
    | "threeQuarterRight"
    | "side"
    | "peeking"
    | "back";

  export type FinnyMood = "cheerful" | "mindful" | "celebrate" | "scanning";

  export interface FinnyMascotProps {
    angle?: FinnyAngle;
    mood?: FinnyMood;
    /** Mengaktifkan micro-interaction tap-to-bounce & kedip satu siklus. */
    interactive?: boolean;
    label?: string;
    className?: string;
  }
  ```
- Dibangun sebagai **Inline Layered SVG Rig** ringan (`~3,8 KB` gzipped, ID gradien unik via `useId()` agar aman dirender beberapa kali di satu layar, 0 HTTP request gambar eksternal, dan menggantikan `public/finny-mascot.svg` placeholder lama pada komponen UI) mengikuti proporsi `public/finny-mascot-mockup.png`.
- **5 titik penempatan kontekstual (tanpa dipasang di baris tabel transaksi padat atau *error state*):**
  1. `components/dashboard/FinnyTipCard.tsx` (`/home`): `angle="threeQuarterLeft"` (menoleh ke angka budget di kiri), `mood` otomatis `mindful` saat salah satu budget `>= 80%` / terlampaui, `cheerful` saat aman, `interactive={true}`.
  2. `components/dashboard/GoalsSummaryCard.tsx` & `components/goals/GoalsSection.tsx` (`/budget`, `/goals`): `angle="front"` + `mood="celebrate"` pada milestone target tabungan `100%` dan insight Advisor.
  3. `components/transactions/ReceiptScanner.tsx` (`ScanningCard`) & scan emas di `components/gold/GoldAssetModal.tsx`: `angle="side"` + `mood="scanning"` mendampingi sapuan *emerald scan beam*.
  4. `components/ui/EmptyState.tsx`: prop opsional `illustration?: "icon" | "finny"` yang merender `FinnyMascot` `angle="peeking"` bertumpu di bibir atas kartu untuk state kosong utama (transaksi, target tabungan, emas), sementara state error tetap memakai ikon standar.
  5. `app/(auth)/waiting-for-approval/page.tsx`: `angle="threeQuarterRight"` + `mood="cheerful"` (melambai ramah) untuk status `PENDING` (*Waiting Room*), sementara status `DECLINED`/`REVOKED` tetap memakai ikon status serius (`Ban` / `Lock`).

## Test Scenario (BDD)

### Unit & Component (`vitest`)

- `lib/wallet-themes.test.ts`: memetakan nama institusi populer secara case-insensitive ke tema gradien yang tepat, jatuh ke fallback Bersama/Pribadi untuk nama tak dikenal/`null`, dan setiap palet memenuhi rasio kontras teks putih WCAG AA (`>= 4.5:1`).
- `lib/haptics.test.ts`: tidak melempar error ketika `navigator.vibrate` tidak tersedia dan tidak memanggil `vibrate` ketika `prefers-reduced-motion: reduce` aktif.
- `components/ui/SegmentedControl.test.tsx`: mendukung klik, navigasi `ArrowRight`/`ArrowLeft`/`Home`/`End`, mengabaikan opsi `disabled` saat tap maupun *pointer scrub*, dan menjaga `aria-selected` yang benar.
- `components/ui/MotionSheet.test.tsx`: mengunci fokus di dalam sheet, menutup hanya sheet teratas saat `Escape` ditekan pada *nested sheet*, menolak tutup via swipe/backdrop saat `busy={true}`, dan menahan *swipe-to-dismiss* ketika `dirty={true}`.
- `components/ui/AnimatedAmount.test.tsx`: merender teks Rupiah eksak pada render awal (bukan `Rp 0`) dan menampilkan masker privasi saat `visible={false}`.
- `components/brand/FinnyMascot.test.tsx`: merender ke-6 variasi `angle` dan ke-4 `mood` dengan ID gradien SVG unik tanpa tabrakan DOM, mendukung `aria-hidden` saat dekoratif maupun `role="img"` saat diberi `label`, dan memicu kelas animasi pegas satu siklus saat `interactive={true}` diklik.

### Browser, E2E & Performance Audit (`playwright` + `bun run build`)

- Seluruh suite test yang sudah ada (`bun run test`, `bun run lint`, `bun run build`, dan Playwright E2E) tetap hijau tanpa regresi fokus/navigasi.
- Verifikasi mobile (`390x844`) dan desktop (`1280x800`) pada tema Terang & Gelap untuk:
  - *Liquid Pill* di `/login`, `/home`, `/transactions`, `AddTransactionSheet`, `/budget`, `/assets`, `/profile`.
  - *Swipe-to-dismiss* `MotionSheet` pada sheet bersih vs *rubber-band snap-back* pada `AddTransactionSheet` yang sudah diisi nominal.
  - *Touch-scrubbing* pada grafik Beranda & Laporan serta highlight `CategoryDonutChart`.
  - Laporan cetak PDF (`@media print`) tetap utuh dan tajam tanpa elemen terpotong animasi.
- Audit ukuran chunk hasil `bun run build` tercatat di `Progress Log` dan memenuhi batas `ADR-011` (`<= +8 KB` gzipped tambahan First-Load JS sinkron).

## Task Breakdown

### Fase 1 — Fondasi Motion Ringan & Primitif Taktil (`ADR-011`, `AC-TACT-1`, `AC-TACT-9`)

- [x] Catat baseline ukuran chunk `bun run build` dari `master` (39 file JS, 2.274,5 KB raw).
- [x] Pasang `motion` (`15.0.3`) dan `@number-flow/react` (`0.6.2`) via Bun (`bun add motion @number-flow/react`).
- [x] Buat `lib/motion-features.ts`, `lib/haptics.ts`, `lib/client-profile.ts`, dan `components/providers/MotionProvider.tsx`; integrasikan di `app/layout.tsx` dan utility animasi CSS GPU di `app/globals.css`.
- [x] Upgrade `components/ui/SegmentedControl.tsx` (*Liquid Pill* + *press swell* + *horizontal pointer scrub*) dan `components/ui/Button.tsx` (respons tekan taktil), plus contoh referensi di `app/(auth)/login/LoginForm.tsx`.
- [x] Unifikasi sisa tab kapsul inline di `MonthlySummaryCard`, `AddTransactionSheet`, `ManualEntryForm`, `ActivityView`, `MonthlyReport`, dan `WalletManageSheet`.
- [x] Tambahkan unit test untuk `SegmentedControl` dan `haptics`.

### Fase 2 — `MotionSheet` Lintas 18+ Dialog & Navigasi Taktil (`AC-TACT-2`, `AC-TACT-8`)

- [x] Bangun `components/ui/MotionSheet.tsx` dengan *drag handle* mobile, *flick-to-dismiss*, proteksi *rubber-band* saat `dirty`/`busy`, *spring scale-fade* desktop, dan kompatibilitas penuh `useDialogFocusTrap` (contoh referensi terpasang di `components/ui/ConfirmActionDialog.tsx`).
- [x] Migrasikan sisa 17+ sheet dan dialog di `transactions/`, `wallets/`, `goals/`, `gold/`, `imports/`, `profile/`, dan `family/` ke `MotionSheet` beserta pendeteksi `dirty` pada sheet formulir dan `busy` saat submit.
- [x] Tambahkan transisi konten halaman `180 ms` (`.page-enter`) pada `components/layout/AppShell.tsx`.
- [x] Upgrade `BottomNav.tsx` dan `FloatingNavbar.tsx` (sliding active nav pill, animasi spring popup `Lainnya`, FAB `+ Tambah`, dan deduplikasi fetch profil lewat `lib/client-profile.ts`).
- [x] Verifikasi perilaku `MotionSheet` (nested sheet/Escape/dirty) lewat `useDialogFocusTrap` + `bunx eslint` dan inspeksi kode; belum ada test DOM otomatis baru karena lingkungan Vitest proyek berbasis server-render.

### Fase 3 — `AnimatedAmount`, Grafik Interaktif & AI Scan (`AC-TACT-3`, `AC-TACT-4`, `AC-TACT-5`)

- [x] Bangun `components/ui/AnimatedAmount.tsx` (`initial={false}` tanpa animasi dari `Rp 0`, `tabular-nums`, dan *blur-morph* privasi `Eye`/`EyeOff`) plus contoh referensi di `components/dashboard/BalanceHero.tsx` dan unit test `AnimatedAmount.test.ts`.
- [x] Pasang `AnimatedAmount` pada `WalletCard`, `MonthlySummaryCard`, `ActivityMonthSummaryCard`, kartu ringkasan `MonthlyReport` (`ArusKasCard`, `BatasAmanCard`, `SaldoPergerakanCard`), `BudgetView`, `GoalsSummaryCard`, dan ringkasan portofolio `GoldPageView`.
- [x] Tambahkan *touch-scrubbing* langsung pada `MonthlySummaryCard.tsx` & `BalanceMovementChart.tsx`, highlight interaktif pada `CategoryDonutChart.tsx`, serta transisi progres & ekspresi halus `FinnyMascot` pada `GoalsSummaryCard` & `GoalsSection`.
- [x] Upgrade tampilan pindai AI pada `ReceiptScanner.tsx` (`ScanningCard`) dan `GoldAssetModal.tsx` dengan *emerald scan beam* GPU + `FinnyMascot` `side`/`scanning` + *staggered reveal* field hasil ekstraksi.

### Fase 4 — Tema Institusi `WalletCard`, Maskot `FinnyMascot` Multi-Sisi, Animasi List/`UndoToast` & Audit Performa (`AC-TACT-6`, `AC-TACT-7`, `AC-TACT-9`, `AC-TACT-10`)

- [x] Revamp `components/brand/FinnyMascot.tsx` menjadi Inline Layered SVG Rig ringan (`angle`: `front` | `threeQuarterLeft` | `threeQuarterRight` | `side` | `peeking` | `back`; `mood`: `cheerful` | `mindful` | `celebrate` | `scanning`; *tap-to-bounce/blink*) sesuai `public/finny-mascot-mockup.png` beserta unit test `FinnyMascot.test.ts`, contoh referensi di `FinnyTipCard` (`threeQuarterLeft`) & `EmptyState` (`peeking`).
- [x] Pasang `FinnyMascot` kontekstual pada `GoalsSummaryCard`/`GoalsSection` (`celebrate` saat target 100%), `ReceiptScanner` & scan Emas (`side` + `scanning`), `EmptyState` (`illustration="finny"` pada transaksi utama dan Emas), serta `/waiting-for-approval` (`threeQuarterRight` untuk status `PENDING`).
- [x] Bangun `lib/wallet-themes.ts` + unit test kontras WCAG AA (`lib/wallet-themes.test.ts`), lalu terapkan pada `components/wallets/WalletCard.tsx` bersama respons tekan taktil.
- [x] Terapkan keluar-masuk item ringan (`AnimatePresence initial={false}`) pada `TransactionList.tsx`, `GoalsSection.tsx`, dan `GoldPageView.tsx`, serta upgrade `UndoToast.tsx` dengan hitung mundur visual 5 detik dan *swipe-to-dismiss*.
- [x] Jalankan `bun run test`, `bunx eslint`, `bun run build`, verifikasi ukuran chunk, dan catat bukti di `Progress Log`.

## Progress Log

| Tanggal | Task selesai | Catatan / deviasi dari plan |
|---|---|---|
| 2026-12-16 | Sesi `/grill-me`, pembuatan branch `feat/tactile-interactivity` dari `master`, penulisan `ADR-011`, pembaruan `DESIGN_SYSTEM.md` §9, `Spec`, dan `Dev Plan` | Belum ada kode aplikasi yang diubah. Menunggu review/persetujuan Product Owner atas paket dokumen DDD dan anggaran performa ringan sebelum masuk Fase 1. |
| 2026-12-16 | Fondasi inti motion ringan (`MotionProvider`, `haptics`, `client-profile`, CSS GPU), primitif `SegmentedControl` (Liquid Pill), `MotionSheet`, `Button`, `AnimatedAmount`, revamp `FinnyMascot` 6 sisi, 6 komponen referensi, 4 unit test baru, dan `handoff-opencode-tactile.md` | `bun run test` (69 file, 680 test) lulus; `eslint` (16 file) 0 error; `bun run build` lulus. |
| 2026-12-16 | Lanjutan Handoff OpenCode (Kelompok A-D): unifikasi tab kapsul, migrasi seluruh sisa sheet/dialog ke `MotionSheet` (18+ sheet termasuk nested `WalletPickerSheet`, `BankPickerSheet`, `InstitutionQuickAddSheet`, `StatementImportSheet`, `ProfileSheet`, `FamilyView`), upgrade `BottomNav`/`FloatingNavbar` (active pill spring + cache profil), `AnimatedAmount` lintas kartu ringkasan, touch-scrubbing grafik & donut highlight, scan beam + Finny scan, `lib/wallet-themes.ts`, `UndoToast` baru, dan `AnimatePresence` daftar | `bun run test`: 70 file, 683 test lulus (termasuk 3 test `wallet-themes`). `bunx eslint components app lib hooks`: 0 error, 2 warning pra-ada di `ledger.ts`. `bun run build`: 45/45 route lulus. Chunk `.next/static/chunks`: 47 file, 2.672,1 KB raw (naik +156,6 KB raw vs 2.515,5 KB raw sebelumnya; seluruh `motion`/`number-flow` tetap di chunk asinkron setelah first paint). |
| 2026-12-18 | Perbaikan temuan code review tactile: invalidasi cache profil saat login/logout/401 dan sinkronisasi nama via event `profile-updated`; `touch-none` pada handle `MotionSheet` dan pill `UndoToast` (drag sentuh panel dibatasi ke handle, mouse tetap didukung); stabilisasi countdown `UndoToast` dengan ref; pencocokan tema institusi berbasis token kata; palet terpisah untuk BSI dan Permata; prop `semantics="radiogroup"` pada `SegmentedControl` untuk `LoginForm`; efek tekan `WalletCard` dipindah ke tombol interaktif; definisi CSS `.touch-pan-y` manual dihapus. | `bunx tsc --noEmit`: lulus. `bun run test`: 71 file, 691 test lulus (termasuk `lib/client-profile.test.ts`, regresi `wallet-themes`, dan semantics `SegmentedControl`). `bunx eslint components app lib hooks`: 0 error, 2 warning pra-ada di `ledger.ts`. `bun run build`: 45/45 route lulus. Tidak ada perubahan schema, database, DTO, atau API Route. |

## Keputusan Teknis

| Tanggal | Keputusan | Alasan | Update Spec/ADR? |
|---|---|---|---|
| 2026-12-16 | Memakai hybrid CSS GPU compositor + async `<LazyMotion strict>` (`motion/react` `m.*`) + `@number-flow/react` tanpa `vaul` | Menjaga tambahan First-Load JS sinkron `<= +8 KB` gzipped dan mempertahankan stack focus-trap *nested sheet* (`useDialogFocusTrap`) yang sudah ada | Ya (`ADR-011`) |
| 2026-12-16 | Melarang `<m.li layout>` global pada seluruh baris `TransactionRow` dan melarang `backdrop-blur` penuh pada overlay modal mobile | Mencegah *layout thrashing* dan penurunan FPS pada ponsel Android kelas menengah saat memuat daftar transaksi panjang | Ya (`ADR-011`, `AC-TACT-9`) |
| 2026-12-16 | `AnimatedAmount` merender nilai server langsung pada mount pertama (tanpa animasi naik dari `Rp 0`) | Menghindari tampilan saldo `Rp 0` sesaat, menghilangkan *layout shift* (CLS = 0), dan menjaga kejelasan angka finansial | Ya (`AC-TACT-3`) |
| 2026-12-16 | `MotionSheet` menerapkan tahanan *rubber-band* + *snap-back* saat form memiliki *dirty state* atau sedang `busy` | Melindungi ketikan transaksi/emas/dompet pengguna agar tidak hilang akibat tersenggol geser ke bawah di mobile | Ya (`AC-TACT-2`) |
| 2026-12-16 | Revamp `FinnyMascot` menjadi Inline Layered SVG Rig 6 sisi (`~3,8 KB` gzipped) menggantikan `<Image src="/finny-mascot.svg">` | Menyelaraskan visual dengan `finny-mascot-mockup.png`, memungkinkan reaksi sudut pandang & mood kontekstual di 5 halaman tanpa beban file Lottie/PNG ratusan KB dan 0% CPU idle | Ya (`AC-TACT-10`, `DESIGN_SYSTEM.md` §9.2) |
| 2026-12-18 | Pencocokan tema institusi memakai batas token kata dan BSI/Permata memiliki palet sendiri; drag sentuh `MotionSheet` hanya dimulai dari handle ber-`touch-none` | Mencegah `Danamon` salah cocok ke `DANA`, menjaga palet institusi tetap spesifik dan kontras AA, serta tidak mengganggu native scroll isi sheet di layar sentuh | Tidak (perbaikan implementasi dalam batas `AC-TACT-6` dan `AC-TACT-2`) |
