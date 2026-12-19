# ADR-011: Arsitektur Animasi Taktil Ringan (Hybrid CSS Compositor + Async `LazyMotion` + `@number-flow/react`)

**Status:** Accepted
**Tanggal:** 2026-12-16 · **Engineer:** Antigravity

## Konteks

Financial Diary membutuhkan peningkatan interaktivitas lintas seluruh halaman (`/home`, `/transactions`, `/budget`, `/wallet`, `/assets`, `/gold`, `/family`, `/profile`, dan `/login`) setara pengalaman aplikasi finansial mobile modern: *Liquid Pill* pada semua *segmented control* (termasuk geser jari horizontal dan *press swell*), *Physics Bottom Sheet* dengan *swipe-to-dismiss* dan proteksi *rubber-band* pada form kotor, angka Rupiah bergulir (*rolling numbers*), *touch-scrubbing* langsung pada grafik, efek pindai AI pada OCR struk/emas, serta transisi navigasi halus.

Namun, Financial Diary didistribusikan sebagai web responsif, PWA, dan APK Android berbasis Trusted Web Activity (TWA) di atas Vercel Hobby tier, serta dipakai oleh anggota keluarga di berbagai kelas perangkat (termasuk ponsel Android kelas menengah dengan RAM dan GPU terbatas). Jika seluruh animasi diimplementasikan secara naif menggunakan bundle penuh `motion` secara *eager* atau memicu *layout projection* (`layout`) pada puluhan baris transaksi sekaligus, ukuran *First-Load JS* akan membengkak (+35–50 KB gzipped), *Interaction to Next Paint* (INP) melambat, dan *frame rate* turun di bawah 60 fps.

*(Catatan penomoran: nomor ADR-009 dan ADR-010 dicadangkan untuk inisiatif paralel Gmail OAuth & PWA Web Push agar tidak terjadi konflik merge antar-branch).*

## Keputusan

Mengadopsi **Arsitektur Motion Hibrida Tiga Lapis** yang membatasi penambahan *First-Load JS* kritis di bawah **+8 KB gzipped**:
1. **Lapis 1 — Native CSS GPU Compositor (0 KB JS):** dipakai untuk *micro-press* tombol/kartu, animasi masuk konten halaman (`180ms`), sapuan garis pindai (*scan beam*) OCR/emas, dan bar hitung mundur 5 detik pada `UndoToast`.
2. **Lapis 2 — Async `<LazyMotion strict>` (`motion/react` `m.*`):** fitur fisika (`domMax`) dimuat secara *asynchronous dynamic import* setelah *first paint*, dikhususkan hanya untuk *gesture* jari dan *shared-layout* (`SegmentedControl` Liquid Pill, `MotionSheet` drag-to-dismiss, indikator aktif `BottomNav`/`FloatingNavbar`, dan keluar-masuk baris yang berubah).
3. **Lapis 3 — `@number-flow/react` dengan `initial={false}`:** khusus untuk nominal ringkasan/saldo utama agar digit bergulir halus tanpa *React re-render* per frame dan tanpa animasi dari `Rp 0` saat halaman pertama dibuka.

## Kontrak Anggaran Performa (Lightweight Budget)

| Metrik / Batasan | Target Wajib | Mekanisme Penjaga |
|---|---|---|
| Tambahan *First-Load JS* sinkron | **<= +8 KB gzipped** | Hanya shell `<LazyMotion>` + `m.*` (~4,6 KB) yang masuk chunk awal; `domMax` di-*import* asinkron setelah hydration. |
| Total chunk motion + angka (asinkron) | **<= 32 KB gzipped** | `domMax` + `@number-flow/react` tanpa memasang library drawer kedua seperti `vaul`/Radix. |
| React re-render saat drag jari | **0 re-render / frame** | Drag `MotionSheet` memakai `MotionValue` langsung ke DOM `transform`; *scrubbing* grafik & pill hanya memanggil `setState` saat indeks hari/tab benar-benar berpindah. |
| Overhead pada daftar transaksi panjang | **0 FLIP pada baris diam** | Dilarang memakai `<m.li layout>` global pada seluruh baris `TransactionRow`; hanya baris yang baru ditambah, dihapus, atau di-restore yang beranimasi (`AnimatePresence initial={false}`). |
| Properti yang boleh dianimasikan | **`transform` & `opacity` saja** | Dilarang menganimasikan `blur()` per-frame, `box-shadow` per-frame, atau memasang `backdrop-blur` layar penuh pada overlay modal mobile. |
| Konsumsi CPU saat *idle* | **0% (0 animasi loop di halaman kerja)** | Tidak ada animasi dekoratif tak berujung di dashboard/transaksi; animasi pindai OCR berhenti total begitu status job selesai. |
| CLS (*Cumulative Layout Shift*) | **0.00** | Semua nominal wajib `tabular-nums` dengan tinggi baris tetap dan render nilai server langsung pada *paint* pertama. |

## Alasan & Alternatif

- **Dipilih karena:**
  - Mempertahankan *stack focus-trap* dan penanganan `Escape` berlapis yang sudah matang di proyek (`useDialogFocusTrap` untuk *nested sheet* seperti `AddTransactionSheet` -> `WalletPickerSheet` -> `WalletFormSheet` -> `BankPickerSheet`) tanpa duplikasi engine dialog.
  - Menjaga *Server Components* dan *First Contentful Paint* tetap secepat `master` karena animasi fisika tidak memblokir render HTML awal.
  - Memberikan rasa taktil setara aplikasi *native* (60/120 fps) di ponsel kelas menengah karena menghindari *full-screen Gaussian blur* dan *layout thrashing*.
- **Alternatif A — Import langsung `motion` (`import { motion } from "motion/react"`) di semua komponen + `<motion.li layout>` di seluruh list (tidak dipilih):** menambah ~34 KB gzipped secara sinkron ke jalur kritis semua route dan menyebabkan perhitungan `getBoundingClientRect()` massal pada daftar transaksi panjang.
- **Alternatif B — Menambahkan `vaul` (`@radix-ui/react-dialog`) di samping `motion` (tidak dipilih):** menambah beban bundle ekstra dan berbenturan dengan manajemen tumpukan dialog (`useDialogFocusTrap`) pada 18+ sheet/modal yang sudah ada.
- **Alternatif C — Murni CSS Transitions tanpa `motion` (tidak dipilih):** CSS murni tidak mampu menangani pelacakan kecepatan geser jari (*flick velocity*), *rubber-band resistance* pada form kotor, maupun perpindahan kapsul antar-elemen DOM (`layoutId`) tanpa patah saat diinterupsi di tengah transisi.

## Trade-off

- **Positif:** ukuran bundle awal tetap ramping, baterai dan GPU ponsel hemat, seluruh 18+ dialog/sheet seragam di balik satu primitif `MotionSheet`, serta seluruh test otomatis (`vitest` & `playwright`) tetap deterministik melalui `<MotionConfig reducedMotion="user">`.
- **Negatif:** developer wajib mengimpor komponen `m` (bukan `motion`) agar fitur `strict` pada `LazyMotion` menjamin tidak ada kebocoran bundle sinkron (pelanggaran akan langsung terdeteksi oleh error `LazyMotion strict` saat pengembangan).
