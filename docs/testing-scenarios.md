# Skenario Regression & E2E Testing — Financial Diary

Daftar skenario yang dicakup oleh [`e2e/full-regression.spec.ts`](../e2e/full-regression.spec.ts) dan aturan sinkronisasinya setiap kali fitur ditambah atau diubah.

Cara menjalankan perintah test (headless & headed) lihat [`docs/testing-regression.md`](./testing-regression.md).

---

## 1. Auth & Responsive Login / Buat Akun
*Test block: `Auth & responsive login/signup validation, invite param, and route guard`*

| ID | Tipe | Skenario | Hasil yang diharapkan |
|---|---|---|---|
| AUTH-01 | Edge / Security | Akses `/home` tanpa sesi (cookie kosong) | Redirect otomatis ke `/login`. |
| AUTH-02 | Edge | Akses `/login?invite=KODE-SALAH-123` saat belum login | Halaman merender normal tanpa error; saat berpindah ke mode `Buat akun`, kolom `Kode undangan` terisi `KODE-SALAH-123`. |
| AUTH-03 | Responsive | Cek judul & tata letak `/login` di mobile (`< 768px`), tablet (`768px–1023px`), dan desktop (`>= 1024px`) | Mobile menampilkan `Financial Diary` + Finny *peeking*; tablet & desktop menampilkan `Selamat datang kembali` dengan banner / split card. |
| AUTH-04 | Regression / A11y | Pindah `radiogroup` dari `Buat akun` kembali ke `Masuk`, lalu langsung submit | Input `displayName` tidak memblokir submit saat animasi keluar `AnimatePresence` berjalan (`required={isSignup}`, `disabled={loading \|\| !isSignup}`). |
| AUTH-05 | Negative | Login dengan email valid dan kata sandi salah | HTTP `401` (dikecualikan dari console error) dan pesan `"Email atau kata sandi salah"` tampil di UI. |
| AUTH-06 | Happy | Login dengan email & kata sandi valid | Redirect ke `/transactions` tanpa console error. |

---

## 2. Home Dashboard & Navigasi
*Test block: `Home dashboard privacy toggle, Finny tap, and responsive navigation`*

| ID | Tipe | Skenario | Hasil yang diharapkan |
|---|---|---|---|
| HOME-01 | Happy | Buka `/home` dengan 1 dompet Bersama bersaldo `Rp1.500.000` | Kartu `Status budget` dan tombol `Sapa Finny` tampil. |
| HOME-02 | Interactive | Ketuk tombol `Sapa Finny` | Maskot merespons tanpa error console. |
| HOME-03 | Edge / Privasi | Klik `Sembunyikan nominal saldo`, lalu klik `Tampilkan nominal saldo` | Nominal disembunyikan (`aria-label` berganti) lalu kembali tampil normal. |
| HOME-04 | Responsive / A11y | *(Khusus viewport `< 768px`)* Buka menu `Lainnya` di `BottomNav`, lalu tekan `Escape` | `aria-expanded` berubah `true` saat terbuka dan kembali `false` saat `Escape` ditekan. |

---

## 3. Wallet & Pencarian Bank
*Test block: `Wallet CRUD, empty validation, bank abbreviation search (BCA/BRI), monogram, and archive/restore`*

| ID | Tipe | Skenario | Hasil yang diharapkan |
|---|---|---|---|
| WAL-01 | Empty State | Buka `/wallet` untuk akun baru | Empty state `"Belum ada dompet"` tampil. |
| WAL-02 | Negative | Submit form `Buat wallet` dengan nama kosong | Alert `"Nama dompet belum diisi"` tampil dan sheet tetap terbuka. |
| WAL-03 | Negative | Cari `"Bank Fiktif XYZ"` di `BankPickerSheet` | Menampilkan `"Tidak ada yang cocok"`. |
| WAL-04 | Happy | Cari singkatan `"BRI"` di `BankPickerSheet` | Opsi pertama adalah `PT BANK RAKYAT INDONESIA (PERSERO) Tbk`. |
| WAL-05 | Happy | Cari singkatan `"BCA"` di `BankPickerSheet` dan pilih | Opsi pertama adalah `PT BANK CENTRAL ASIA Tbk` dan terisi ke form dompet. |
| WAL-06 | Happy | Buat dompet `Pribadi` bernama `BCA Regression` dengan saldo awal `1000000` | Kartu tampil di `Daftar wallet` dengan monogram teks **`BCA`** (bukan `PB`). |
| WAL-07 | Edge | Arsipkan `BCA Regression` lewat `Kelola` -> konfirmasi, lalu buka `Lihat dompet arsip` dan klik `Pulihkan` | Dompet berpindah ke Arsip, lalu kembali aktif di `Daftar wallet`. |

---

## 4. Transaksi, Soft Delete, Trash & Laporan Bulanan
*Test block: `Transactions (expense, income, transfer), validation, soft delete/Trash restore, and monthly report`*

| ID | Tipe | Skenario | Hasil yang diharapkan |
|---|---|---|---|
| TRX-01 | Negative | Submit form `Tambah transaksi` dengan nominal kosong | Pesan validasi `"Jumlah harus lebih dari 0"` tampil. |
| TRX-02 | Happy | Tambah pengeluaran `Rp150.000`, kategori `Makanan`, toko `Warung Regression` | Baris `Warung Regression` tampil di daftar `/transactions`. |
| TRX-03 | Edge / Soft Delete | Hapus `Warung Regression` -> konfirmasi -> cek `UndoToast` | Muncul tombol `Undo (` dengan countdown. |
| TRX-04 | Edge / Restore | Buka tab `Trash`, klik `Pulihkan`, tunggu proses selesai, kembali ke tab `Transaksi` | Tombol `Pulihkan` menghilang dan `Warung Regression` kembali tampil di tab `Transaksi`. |
| TRX-05 | Happy | Buka `/transactions?add=1&type=MONEY_IN`, tambah pemasukan `Rp500.000`, kategori `Pendapatan` | Baris `+Rp500.000` tampil di daftar transaksi. |
| TRX-06 | Happy / Edge | Buka `/transactions?add=1&type=TRANSFER`, transfer `Rp200.000` dari `BCA Sumber` ke `Mandiri Tujuan` | Mutasi transfer `Rp200.000` tersimpan dan tampil di daftar transaksi. |
| TRX-07 | Happy | Klik `Laporan`, cek halaman ringkasan, lalu klik `Kembali ke transaksi` | URL berpindah ke `view=ringkasan`, bagian `Batas aman` tampil, dan tombol kembali memulihkan daftar transaksi. |
| TRX-08 | Negative / Empty State | Isi pencarian transaksi dengan `"tidakadayangcocok999"` | Empty state `"Belum ada transaksi"` tampil. |

---

## 5. Budget, Target Tabungan, Aset Emas, Keluarga & Profil
*Test block: `Budget scope isolation, Goals live detail update & inert lock, Gold, Family, and Profile sync`*

| ID | Tipe | Skenario | Hasil yang diharapkan |
|---|---|---|---|
| BUD-01 | Negative | Buka `/budget` saat nominal belum diisi | Tombol `Simpan budget` dalam keadaan `disabled`. |
| BUD-02 | Happy | Isi budget Bersama `3000000` dan klik `Simpan budget` | Muncul pesan `"Budget bersama tersimpan"`. |
| BUD-03 | Edge / Isolation | Pindah tab `Mode budget` ke `Pribadi` | Menampilkan `"Belum ada budget pribadi"` (terpisah dari budget Bersama). |
| GOL-01 | Happy | Buka `/goals`, buat target `Dana Darurat Regression` (`5000000`) | Target baru muncul di daftar. |
| GOL-02 | Regression / A11y | Buka `GoalDetailSheet`, klik `Catat progres` | Sheet detail di belakang otomatis memiliki atribut `inert=""`. |
| GOL-03 | Regression / Happy | Simpan progres `1000000` | `GoalDetailSheet` langsung ter-update menjadi `Terkumpul Rp1.000.000 dari Rp5.000.000` (`20%`) tanpa perlu dibuka ulang. |
| GOL-04 | Negative | Di `Koreksi progres`, masukkan `2000000` (melebihi saldo terkumpul) | Server menolak (`HTTP 422`, dikecualikan dari console error) dan alert `"tidak boleh minus"` tampil. |
| GLD-01 | Empty State | Buka `/assets?tab=emas` | Heading `"Belum ada catatan emas"` tampil. |
| GLD-02 | Happy | Klik `Tambah Emas`, isi `Antam Regression 1g`, berat `1` gr, modal beli `Rp2.100.000`, simpan | Item `Antam Regression 1g` tersimpan dan tampil di daftar portofolio emas. |
| FAM-01 | Empty State | Buka `/family` | Teks `"Belum ada aktivitas bersama"` tampil. |
| PRF-01 | Happy | Buka `/profile`, ubah nama menjadi `Owner Regression` dan simpan | Heading nama di profil langsung berubah menjadi `Owner Regression`. |

---

## 6. Spec Spesialis Aktif Lainnya di `e2e/`

Selain `e2e/full-regression.spec.ts`, 4 spec spesialis berikut tetap aktif dan dijalankan oleh `bun run test:regression:all`:
- `e2e/ocr-retry.spec.ts` — retry job OCR, konflik retry, dan fallback gambar tidak tersedia.
- `e2e/login-boot.spec.ts` — SSR HTML form login (tanpa stuck loading) dan prefill kode undangan.
- `e2e/smoke.spec.ts` — smoke test ketersediaan rute dasar.
- `e2e/theme.spec.ts` — preferensi tema Light / Dark / System serta sinkronisasi dengan OS.

---

## 7. Console Health Check (Semua Test)

Setiap test di `e2e/full-regression.spec.ts` memakai `trackConsoleErrors(page)` dan wajib berakhir dengan **0 console error** (kecuali HTTP `401` pada `AUTH-05` dan HTTP `422` pada `GOL-04` yang memang diuji sebagai *negative case*).

---

## 7. Template Menambah Skenario Baru

Saat menambah fitur baru, tambahkan baris pada tabel di atas dan test terkait di `e2e/full-regression.spec.ts` dengan format:

```markdown
| <FITUR>-XX | Happy / Negative / Edge | <Langkah singkat user> | <Hasil yang diharapkan> |
```
