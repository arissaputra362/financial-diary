# Dev Plan: Halaman Profil (UI/UX Baru)

**Status:** Implementasi dan verifikasi lokal selesai; QA/release review menunggu
**Tanggal:** 2026-11-19
**Engineer:** Lukas (Fullstack Developer)
**Spec:** `docs/spec/feat-profile-ui.md`
**Design:** `docs/design/07-profile.md`
**Approval:** plan `profile-uiux-redesign.md` disetujui pemilik produk (2026-11-19)

## Ringkasan Teknis

Halaman `/profile` dipecah menjadi satu kartu identitas, tiga section baris, dan tiga sheet per tugas. Logika simpan nama, foto, dan kata sandi pindah dari halaman ke masing-masing sheet. Halaman tetap memegang cache `me`, `avatarVersion`, event `profile-avatar-updated`, state error load, dan toast.

## Ruang Implementasi

| Berkas | Perubahan |
|---|---|
| `components/profile/ProfileSheet.tsx` | Baru. Sheet dasar (bottom sheet mobile, dialog `sm`) dengan focus trap dan animated close |
| `components/profile/ProfileSection.tsx` | Baru. Section card dan baris pengaturan |
| `components/profile/ProfileToast.tsx` | Baru. Toast sukses/error lokal |
| `components/profile/EditNameSheet.tsx` | Baru. Form ubah nama |
| `components/profile/EditAvatarSheet.tsx` | Baru. Upload foto + preset avatar |
| `components/profile/ChangePasswordSheet.tsx` | Baru. Ganti kata sandi |
| `components/profile/AvatarPreview.tsx` | Tambah ukuran `xl` (64px) untuk kartu identitas |
| `components/profile/ThemeControl.tsx` | Judul `text-[15px] font-semibold` agar konsisten dengan section |
| `app/profile/page.tsx` | Tulis ulang: satu identitas, section baris, sheet, toast, error + retry |

## Interface & Contract

- Tanpa perubahan endpoint, schema DB, autentikasi, atau dependency.
- `PATCH /api/profile`, `PUT /api/profile/avatar`, `PUT /api/profile/password` dipakai apa adanya.
- Event `profile-avatar-updated` dan `avatarVersion` dipertahankan.
- Preset aktif dideteksi dari query `version` pada URL avatar, lalu dicocokkan segmen `preset:<id>` persis, tanpa API baru.

## Keputusan Teknis

| Tanggal | Keputusan | Alasan | Update Spec/ADR? |
|---|---|---|---|
| 2026-11-19 | Hapus field `emoji` dari daftar preset | Tidak pernah dirender (data mati) | Tidak, sudah dicatat di Spec |
| 2026-11-19 | `ProfileSheet.footer` menerima render function | Tombol Batal butuh animated close yang sama dengan tombol X | Tidak |
| 2026-11-19 | Tombol "Ubah" hanya di baris Nama | Menghindari dua kontrol aksi identik di kartu identitas dan daftar | Tidak |
| 2026-11-19 | Ukuran avatar `xl` ditambahkan ke `AvatarPreview` | Kartu identitas memakai avatar 64px sesuai design | Tidak |
| 2026-11-19 | Input kata sandi memakai `Field` + `controlClasses` dengan tombol mata absolut | `Input` belum punya slot ikon di dalam kontrol; tetap memakai `Field` bersama | Tidak |
| 2026-11-20 | Tema menjadi baris + sheet memakai `SegmentedControl` | Mengikuti mockup yang disetujui: pilihan diskrit di child screen, baris hanya menampilkan nilai aktif | Spec/design diperbarui |
| 2026-11-20 | `SegmentedOption` diberi `icon` opsional | Sheet tema butuh ikon Monitor/Sun/Moon tanpa membuat kontrol baru; pemakaian lain tidak berubah | Tidak |
| 2026-11-20 | `ProfileSheet` menerima `initialFocusRef` | Fokus awal harus ke field utama, bukan tombol X; trap tetap mengembalikan fokus ke pemicu | Tidak |

## Test Scenario (BDD)

- Buka Profil: hanya satu identitas, tanpa avatar di header.
- Ubah nama: tombol simpan nonaktif saat kosong/tidak berubah; sukses menutup sheet dan menampilkan toast.
- Ganti foto: panduan 2MB/JPG/PNG/WebP terlihat; preset aktif bertanda centang dan `aria-pressed`.
- Ganti kata sandi: validasi minimal 8 karakter dan konfirmasi tidak sama tampil per field.
- Keluar: dialog konfirmasi tampil; batal tidak mengeluarkan sesi.
- Load gagal: kartu error + "Coba lagi"; 401 mengarah ke `/login`.
- Keyboard: Tab berputar di dalam sheet, Escape menutup.
- Layout: 360px tanpa overflow horizontal; target sentuh 44px+.
- Tema terang dan gelap: kontras AA pada teks yang berubah.

## Task Breakdown

- [x] Dokumen: Spec, Design, Dev Plan, update doc 04 §5 dan DESIGN_SYSTEM §12.
- [x] Komponen dasar: `ProfileSheet`, `ProfileSection`, `ProfileToast`, rapikan `ThemeControl`.
- [x] Sheet per tugas: nama, foto, kata sandi.
- [x] Susun ulang `app/profile/page.tsx`.
- [x] Jalankan `bun run lint`, `bun run test`, `bun run build`.
- [x] Screenshot `/profile` light/dark pada 390x844 dan 1440x1000.
- [ ] QA sign-off dan release approval.

## Progress Log

| Tanggal | Task selesai | Catatan / deviasi dari plan |
|---|---|---|
| 2026-11-19 | Implementasi komponen, sheet, dan halaman | Mengikuti plan. Tombol "Ubah" hanya di baris Nama, bukan digandakan di kartu identitas. `AvatarPreview` mendapat ukuran `xl` 64px agar sesuai design. |
| 2026-11-19 | Gate otomatis | `bun run lint`: 0 error, 18 warning lama di berkas di luar lingkup. `bun run test`: 53 berkas, 571 tes lulus. |
| 2026-11-19 | `bun run build` | Kompilasi Next.js berhasil, tetapi type-check gagal pada 3 error lama di `components/reports/MonthlyReport.tsx` (perubahan working tree yang tidak terkait dan tidak disentuh). `bunx tsc --noEmit` hanya melaporkan 3 error itu; tidak ada error di berkas Profil. |
| 2026-11-19 | Screenshot QA | `docs/revamp/screenshots/profile/`: `profile-390-light.png`, `profile-390-dark.png`, `profile-1440-light.png`, `profile-1440-dark.png`, plus sheet nama dan avatar. Tidak ada overflow horizontal dan tidak ada console error pada 390px/1440px. |
| 2026-11-20 | Samakan dengan mockup + tutup 6 temuan QA | Empat section seragam, baris Email read-only dengan catatan di kanan, Keluarga [Buka], Keluar sebagai tombol danger, Tema sebagai baris + sheet `SegmentedControl`. Ditambahkan `initialFocusRef`, parsing versi preset, pemetaan kode error sandi, validasi file di klien, cek `response.ok` logout, dan ring fokus pada empat kontrol. |
| 2026-11-20 | Verifikasi perilaku (Playwright lokal) | Email non-fokusabel, fokus awal `profile-name`, fokus kembali ke "Ubah", tema Gelap/Terang tersimpan, preset Daun `aria-pressed=true` + 1 badge setelah reload, file non-gambar ditolak tanpa request PUT, tidak ada overflow di 360px, tanpa console error. |
| 2026-11-20 | Gate ulang | `bun run lint` 0 error; `bun run test` 571 lulus; `bunx tsc --noEmit` hanya 3 error lama di `MonthlyReport.tsx`; `bun run build` berhenti di 3 error lama itu setelah kompilasi berhasil. Tidak ada error dari berkas Profil. |
