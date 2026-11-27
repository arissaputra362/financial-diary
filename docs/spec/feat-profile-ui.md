# Spec: Halaman Profil (UI/UX Baru)

**Status:** Disetujui pemilik produk (approval plan `profile-uiux-redesign.md`, 2026-11-19). Siap implementasi.
**Tanggal:** 2026-11-19
**PRD:** Fitur akun yang sudah ada (`docs/design/04-auth-and-household-admin.md` §5)
**Design source:** `docs/design/07-profile.md`

## Overview

Halaman `/profile` disusun ulang menjadi satu kartu identitas ditambah daftar pengaturan berbentuk baris. Setiap tugas edit punya sheet sendiri: ubah nama, ganti foto, dan ganti kata sandi. Seluruh form memakai primitives bersama (`Field`, `Input`, `Button`, `Card`, `ConfirmActionDialog`) sehingga label, error, dan tinggi kontrol konsisten dengan halaman lain.

Tidak ada perubahan API, schema database, autentikasi, atau dependensi.

## User Flow

1. Pengguna membuka Profil dari navigasi.
2. Kartu identitas menampilkan avatar, nama, email, peran, dan status.
3. Di bagian Informasi pribadi, pengguna dapat mengubah nama atau membuka halaman Keluarga. Email bertanda tidak dapat diubah.
4. Di bagian Keamanan, pengguna dapat membuka sheet ganti kata sandi atau memilih Keluar.
5. Di bagian Tampilan, pengguna memilih mode Sistem, Terang, atau Gelap.
6. Setiap penyimpanan yang berhasil menutup sheet dan menampilkan satu toast. Penyimpanan yang gagal menampilkan error di field terkait dan memindahkan fokus ke field itu.

## Behavior Detail

### AC-PROFILE-1: Satu identitas

- **Kondisi:** halaman Profil dimuat.
- **Yang terjadi:** identitas (avatar, nama, email) hanya muncul di satu kartu identitas. `PageHeader` tidak menampilkan avatar besar.
- **Yang tidak boleh terjadi:** avatar dan nama tampil ganda di header dan kartu.

### AC-PROFILE-2: Satu tugas, satu sheet

- **Kondisi:** pengguna memilih Ubah nama, Ganti foto, atau Ganti kata sandi.
- **Yang terjadi:** sheet khusus untuk tugas itu terbuka, berisi hanya field tugas tersebut.
- **Yang tidak boleh terjadi:** modal gabungan berisi nama, foto, dan kata sandi sekaligus.

### AC-PROFILE-3: Form memakai primitives bersama

- **Kondisi:** pengguna mengisi form nama atau kata sandi.
- **Yang terjadi:** setiap field memakai `Field`/`Input` dengan label terhubung, helper, `aria-invalid`, dan error per field. Setelah submit gagal, fokus pindah ke field pertama yang error.
- **Yang tidak boleh terjadi:** input mentah tanpa label terhubung atau error yang ditumpuk menjadi satu paragraf.

### AC-PROFILE-4: Preset avatar jelas

- **Kondisi:** sheet Ganti foto terbuka.
- **Yang terjadi:** preset aktif terlihat (centang dan `aria-pressed`), preset yang sedang disimpan menampilkan spinner sendiri, dan preset lain dinonaktifkan selama proses.
- **Yang tidak boleh terjadi:** status preset aktif tidak terlihat atau item diproses tanpa indikator.

### AC-PROFILE-5: Panduan upload terlihat

- **Kondisi:** pengguna melihat bagian unggah foto.
- **Yang terjadi:** teks "JPG, PNG, atau WebP. Maksimal 2 MB." tampil sebelum upload.
- **Yang tidak boleh terjadi:** aturan server baru muncul setelah upload gagal.

### AC-PROFILE-6: Kegagalan load jujur

- **Kondisi:** `GET /api/auth/me` gagal selain 401.
- **Yang terjadi:** kartu error "Profil belum bisa dimuat." muncul dengan tombol "Coba lagi" yang memuat ulang data. 401 tetap mengarahkan ke `/login`.
- **Yang tidak boleh terjadi:** halaman merender profil kosong atau nama/email palsu.

### AC-PROFILE-7: Toast konsisten

- **Kondisi:** nama, foto, atau kata sandi berhasil disimpan.
- **Yang terjadi:** satu toast `role="status"` mengumumkan hasil dan hilang otomatis dalam lima detik. Toast juga bisa ditutup manual.
- **Yang tidak boleh terjadi:** pesan sukses tersebar di beberapa tempat atau menetap permanen.

### AC-PROFILE-8: Keluar dengan konfirmasi

- **Kondisi:** pengguna memilih baris Keluar.
- **Yang terjadi:** dialog konfirmasi "Keluar dari akun ini?" tampil; keluar hanya berjalan setelah dikonfirmasi.
- **Yang tidak boleh terjadi:** tombol logout mengambang tanpa konfirmasi.

### AC-PROFILE-9: Aksesibilitas dan layout

- **Kondisi:** pengguna memakai keyboard atau layar sempit.
- **Yang terjadi:** Tab dan Escape bekerja di semua sheet, target sentuh minimal 44px, tidak ada overflow horizontal di 360px, dan dialog punya `aria-labelledby` serta `aria-describedby`.
- **Yang tidak boleh terjadi:** fokus terperangkap di luar panel atau konten terpotong.

### AC-PROFILE-10: Kontras kedua tema

- **Kondisi:** mode terang atau gelap aktif.
- **Yang terjadi:** teks yang berubah memakai token semantik dan lolos kontras WCAG AA.
- **Yang tidak boleh terjadi:** warna literal baru atau pasangan warna gagal kontras.

### AC-PROFILE-11: Gate otomatis

- **Kondisi:** implementasi selesai.
- **Yang terjadi:** `bun run lint`, `bun run test`, dan `bun run build` lulus.
- **Yang tidak boleh terjadi:** gate dilewati atau hasilnya dilaporkan tanpa bukti.

### AC-PROFILE-12: Kontrak tetap

- **Kondisi:** implementasi selesai.
- **Yang terjadi:** endpoint `PATCH /api/profile`, `PUT /api/profile/avatar`, `PUT /api/profile/password`, event `profile-avatar-updated`, dan cache-bust `avatarVersion` dipakai apa adanya. Tidak ada dependensi baru.
- **Yang tidak boleh terjadi:** perubahan endpoint, schema DB, atau dependency.

## Edge Case

- Avatar belum ada: inisial nama tampil dari `AvatarPreview`.
- Preset aktif dideteksi dari URL avatar yang memuat `preset:<id>`.
- `keluarga` null: baris menampilkan "Belum ada keluarga".
- Server mengembalikan error kata sandi tanpa pemetaan field: tampil satu alert ringkas di dalam sheet.
- Sheet tidak boleh bertumpuk dengan dialog lain; konfirmasi keluar dibuka dari halaman, bukan dari dalam sheet.

## Constraint Bisnis

- Tanpa perubahan endpoint, schema DB, autentikasi, atau dependency baru.
- Hanya token semantik di `app/globals.css`; tanpa warna baru.
- Teks UI tanpa em dash.
- Baris Email read-only tanpa tombol palsu.
- Perubahan di luar halaman Profil tidak termasuk.

## Out of Scope

- Daftar perangkat aktif, hapus akun, editor crop avatar, i18n, dan perubahan navigasi global.
- Server Component refactor dan perubahan `/api/auth/me`.

## Review Gates

- UI/UX Designer: rancangan di `docs/design/07-profile.md` mengikuti approval plan 2026-11-19.
- QA: verifikasi AC-PROFILE-1 sampai 12 sebelum release approval.
