# Design: Halaman Profil

**Status:** Disetujui pemilik produk melalui approval plan `profile-uiux-redesign.md` (2026-11-19).
**Tanggal:** 2026-11-19
**Spec:** `docs/spec/feat-profile-ui.md`
**Design system:** `docs/revamp/docs/DESIGN_SYSTEM.md`

## 1. Tujuan

- Satu identitas hanya muncul di satu tempat.
- Semua aksi pengaturan akun ada di daftar baris yang mudah dipindai.
- Satu tugas edit, satu sheet.
- Semua form memakai primitives bersama, dengan state loading, error, dan sukses yang jujur.

## 2. Information architecture (mobile-first)

```
PageHeader
  eyebrow: Akun
  title: Profil
  description: Kelola identitas, keamanan, dan tampilan aplikasimu.

Identity card
  avatar 64px + tombol kamera (buka Ganti foto)
  nama
  email
  chip peran (Pemilik keluarga / Anggota) + chip status (Aktif)

Section "Informasi pribadi"
  Nama       nilai              [Ubah]
  Email      nilai              Tidak dapat diubah (kanan, non-fokus)
  Keluarga   nama keluarga      [Buka >]

Section "Keamanan"
  Kata sandi ••••••••           [Ganti]
  Keluar (danger)               [Keluar]

Section "Tampilan"
  Tema       nilai aktif        [Ubah]
  (baris membuka sheet "Pilihan tema": Sistem / Terang / Gelap)
```

Catatan:

- Email read-only tanpa tombol palsu, tidak fokusable.
- Keluar berada di seksi Keamanan sebagai baris danger dengan tombol konfirmasi.
- Tema adalah baris yang menampilkan nilai aktif; pilihan ada di sheet terpisah.

## 3. Wireframe teks

### 3.1 Mobile 390px

```
┌──────────────────────────────────────┐
│ AKUN                                 │
│ Profil                               │
│ Kelola identitas, keamanan, dan      │
│ tampilan aplikasimu.                 │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │ (AV) [kamera]  Nama Pengguna     │ │
│ │                nama@email.test   │ │
│ │                [Pemilik] [Aktif] │ │
│ └──────────────────────────────────┘ │
│                                      │
│ ┌ Informasi pribadi ───────────────┐ │
│ │ Nama      Nama Pengguna [Ubah]   │ │
│ │ Email     nama@email.test        │ │
│ │                    Tidak dapat   │ │
│ │                    diubah        │ │
│ │ Keluarga  Kel. Contoh    Buka >  │ │
│ └──────────────────────────────────┘ │
│                                      │
│ ┌ Keamanan ────────────────────────┐ │
│ │ Kata sandi •••••••• [Ganti]      │ │
│ │ 🚪 Keluar     [Keluar]           │ │
│ │    Perlu masuk lagi untuk        │ │
│ │    memakai aplikasi.             │ │
│ └──────────────────────────────────┘ │
│                                      │
│ ┌ Tampilan ────────────────────────┐ │
│ │ Tema      Terang      [Ubah]     │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

Sheet "Pilihan tema":

```
┌ Pilihan tema ──────────────────────┐
│ Berlaku untuk semua halaman        │
│ aplikasi. Perubahan langsung       │
│ tersimpan.                         │
│ [Sistem] [Terang] [Gelap]          │
│ Sistem mengikuti pengaturan        │
│ perangkatmu. Pilihan lain hanya    │
│ mengubah aplikasi ini.             │
│ [Tutup]                            │
└────────────────────────────────────┘
```

### 3.2 Desktop 1440px

Konten memakai kolom baca `max-w-3xl` yang terpusat di dalam `AppShell`. Kartu identitas dan tiga section disusun vertikal dengan jarak `space-y-5`.

```
PageHeader (judul + deskripsi di kiri)
Identity card (avatar 64px, nama, email, chip)
Informasi pribadi (baris penuh)
Keamanan (baris penuh)
Tampilan (baris penuh)
```

## 4. Spesifikasi komponen

### 4.1 ProfileSection

- Container `Card` dengan `p-0`.
- Header `px-5 pt-5 pb-3`: ikon 16px `text-green`, judul `text-[15px] font-semibold text-ink`.
- Baris `divide-y divide-row-divider`, tiap baris `min-h-14 px-5 py-3`.
- Label `text-sm font-medium text-ink`, nilai `text-sm text-ink-2`, aksi di kanan.
- Baris read-only menampilkan catatan di kanan tanpa kontrol dan tanpa tab stop.
- Varian `danger` untuk baris Keluar (`text-danger`, ikon `LogOut`) dengan tombol danger di kanan.
- Baris yang merupakan link atau tombol memakai seluruh area sebagai target sentuh 44px+ dan ring fokus yang terlihat.

### 4.2 ProfileSheet

- Mobile: bottom sheet `rounded-t-3xl`, scrim `bg-scrim/45`.
- `sm` ke atas: dialog `sm:max-w-lg sm:rounded-3xl`.
- Panel `p-5 sm:p-6`, `max-h-[90vh] overflow-y-auto`.
- Header: `h2` + deskripsi `p` + tombol X 44px. Wajib `aria-labelledby` dan `aria-describedby`.
- Memakai `useDialogFocusTrap` dan `useAnimatedClose`.
- Fokus awal diarahkan ke field/aksi utama (`initialFocusRef`), bukan tombol X; fokus kembali ke pemicu saat sheet ditutup.
- Footer: `flex flex-col-reverse gap-2 sm:flex-row sm:justify-end` dengan Batal dan aksi utama.

### 4.3 Sheet Ubah nama

- Input `profile-name`, label "Nama yang ditampilkan", `maxLength=60`.
- Helper: "Nama ini tampil di beranda dan daftar anggota keluarga. Maksimal 60 karakter."
- Tombol "Simpan nama" nonaktif saat kosong atau tidak berubah; label loading "Menyimpan nama".
- Sukses: tutup sheet dan toast. Gagal: error di bawah field dan fokus ke input.

### 4.4 Sheet Ganti foto

- Pratinjau avatar saat ini (`AvatarPreview`, `interactive={false}`).
- Tombol "Unggah foto" (`Button` secondary + ikon `ImagePlus`) memicu input file tersembunyi.
- Helper: "JPG, PNG, atau WebP. Maksimal 2 MB."
- Grid preset 4 kolom, target sentuh 44px+, `aria-pressed`, centang pada preset aktif, spinner pada preset yang disimpan.
- Deteksi preset aktif dengan membaca query `version` lalu mencocokkan segmen `preset:<id>` persis.
- Validasi tipe dan ukuran di klien (JPG/PNG/WebP, maksimal 2 MB) sebelum request; pesan error tidak memuat path lokal.
- Sukses: tutup sheet dan toast "Foto profil diperbarui." Gagal: alert di atas grid.

### 4.5 Sheet Ganti kata sandi

- Tiga field (saat ini, baru, ulangi) memakai `Field` dengan tombol tampil/sembunyikan 44px.
- Validasi inline: saat ini wajib, baru minimal 8 karakter, ulangi harus sama.
- Helper: "Minimal 8 karakter. Perangkat lain akan diminta masuk kembali."
- Error berkode `CURRENT_PASSWORD_INVALID` dipetakan ke field saat ini, `PASSWORD_UNCHANGED` ke field baru.
- Sukses: tutup sheet dan toast. Gagal selain kode di atas: alert ringkas, bukan error per field.

### 4.6 Sheet Pilihan tema

- Baris Tema membuka sheet berjudul "Pilihan tema".
- Deskripsi: "Berlaku untuk semua halaman aplikasi. Perubahan langsung tersimpan."
- Pilihan Sistem/Terang/Gelap memakai `components/ui/SegmentedControl.tsx` (`role="tablist"`, roving tab, `min-h-11`), dengan ikon Monitor/Sun/Moon.
- Pilihan langsung tersimpan lewat `lib/theme.ts`; tidak ada tombol Simpan.
- Helper: "Sistem mengikuti pengaturan perangkatmu. Pilihan lain hanya mengubah aplikasi ini."
- Footer hanya tombol "Tutup".

### 4.7 Toast

- `role="status"`, `aria-live="polite"`, pill `fixed inset-x-4 bottom-24 z-50` dengan `bg-navy/95 text-white`.
- Auto-dismiss 5 detik, tombol tutup 44px.

## 5. State

| State | Tampilan |
|---|---|
| Loading | Skeleton: header, kartu identitas, dua kartu baris |
| Error load | `Card variant="danger"`: "Profil belum bisa dimuat." + penjelasan + tombol "Coba lagi" |
| 401 | Redirect ke `/login` |
| Tanpa avatar | Inisial nama dari `AvatarPreview` |
| Sheet menyimpan | Tombol loading, `aria-busy` pada form |
| Sukses | Toast, sheet tertutup |

## 6. Aksesibilitas

- Target sentuh minimal 44px; tidak ada overflow horizontal di 360px.
- Tab dan Escape bekerja di setiap sheet.
- Fokus kembali ke pemicu setelah sheet tertutup.
- Fokus berpindah ke field pertama yang error setelah submit gagal.
- Kontras AA di mode terang dan gelap memakai token semantik.
- Label aksi spesifik: "Ubah", "Ganti", "Buka", "Keluar".
- Tidak ada em dash pada teks UI.
