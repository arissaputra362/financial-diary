# Spec: Sinkronisasi Email Slip Gmail & Notifikasi PWA

**Penulis:** PM / System Analyst (Draft) · **Tanggal:** 2026-12-15 · **Status:** Draft — menunggu approval PM
**PRD:** `docs/PRD.md#fitur-9-sinkronisasi-email-slip-gmail--notifikasi-pwa`
**AC yang di-cover:** AC-F9-1 s.d. AC-F9-10
**Bergantung pada:** `feat-auth-approval.md` (User & Household isolation), `feat-wallets.md` (Default Wallet & Scope Pribadi/Bersama), `feat-transactions-ocr.md` (Kategori kanonik, Soft Delete, Gemini fail-closed), `feat-profile-ui.md` (Halaman Profil & Pengaturan)

---

## Overview

Fitur ini memungkinkan anggota keluarga menghubungkan akun Gmail pribadinya (read-only) ke Financial Diary agar email slip transaksi dari bank dan e-wallet (mis. bukti transfer, pembayaran QRIS, e-receipt merchant) dapat dibaca otomatis oleh sistem, dicatat sebagai transaksi atau antrean konfirmasi, dan langsung mengirimkan **notifikasi push ke HP pengguna melalui PWA**.

Prinsip utama:
1. **Otomatis yang Aman (Hybrid Auto-Save + Review)**: Email slip yang sangat jelas (`confidence >= 0.85`, nominal & tanggal lengkap, dompet tujuan terpetakan tanpa ambigu, bukan duplikat) dan berasal dari pengguna yang mengaktifkan mode *Catat Otomatis* langsung tercatat ke dompet yang sesuai. Slip yang meragukan, dompetnya ambigu, mata uang asing, atau dicurigai duplikat masuk ke antrean *Perlu Konfirmasi* agar tidak merusak saldo.
2. **Smart Wallet Routing 3 Lapis (Multi-Bank dalam 1 Gmail)**: Karena 1 akun Gmail umumnya menerima email dari banyak bank/e-wallet (BCA, Mandiri, Jago, GoPay, dll.), sistem mencocokkan dompet secara berurutan: (1) aturan mapping eksplisit + *auto-learning* (termasuk 4 digit terakhir rekening bila ada), (2) auto-match otomatis ke metadata bank dompet existing (`officialInstitution` / `customInstitution` / nama dompet) jika hanya ada tepat 1 dompet yang cocok, (3) masuk `NEEDS_REVIEW` jika ambigu/tidak dikenali (atau fallback opsional bila diaktifkan user).
3. **Multi-Gmail per User + Anti-Duplikat Keluarga**: Satu user boleh menghubungkan hingga **3 akun Gmail aktif**, namun dalam satu household **satu alamat Gmail yang sama hanya boleh terhubung aktif oleh satu anggota** agar transaksi dompet `SHARING` tidak tercatat ganda.
4. **Privasi Privat-per-User**: Koneksi Gmail, aturan mapping, daftar email yang dipindai, dan antrean *Perlu Konfirmasi* hanya dapat diakses oleh pemilik akun Gmail tersebut. Anggota keluarga lain (termasuk Owner) tidak pernah melihat email atau draft milik anggota lain. Transaksi baru terlihat oleh keluarga hanya jika dicatat ke dompet berscope `SHARING`.
5. **Notifikasi HP Native via PWA**: Pengguna mendapat notifikasi real-time di HP (Android Chrome & iOS Home Screen PWA) setiap kali transaksi berhasil dicatat otomatis atau ada slip baru yang perlu dikonfirmasi, lengkap dengan deep-link langsung ke detail transaksi atau form konfirmasi.
6. **Minimisasi Data & Hemat Free Tier**: Sistem tidak menyimpan isi HTML/body email mentah maupun nomor rekening penuh secara permanen di database, hanya metadata minimal, opsional 4 digit terakhir rekening (`accountLast4`), dan hasil ekstraksi terstruktur. Email non-slip (OTP, promo, newsletter) disaring lebih dulu sebelum memanggil Gemini.

---

## User Flow

1. **Mengaktifkan Notifikasi HP (PWA)**:
   - User membuka halaman **Profil (`/profile`)** -> seksi **Otomatisasi & Notifikasi** -> pilih **Notifikasi HP**.
   - Jika perangkat iOS dan belum di-install ke Home Screen, aplikasi menampilkan panduan singkat cara *Tambahkan ke Layar Utama* terlebih dahulu.
   - User menekan tombol **Aktifkan Notifikasi** -> browser meminta izin notifikasi -> perangkat terdaftar -> user dapat menekan **Kirim Notifikasi Uji Coba** untuk memastikan notifikasi masuk ke HP.
2. **Menghubungkan Akun Gmail & Aturan Dompet**:
   - Di halaman **Profil (`/profile`)**, user memilih **Sinkronisasi Gmail** -> menekan **Hubungkan Gmail** (dapat menambahkan hingga 3 akun Gmail aktif).
   - User diarahkan ke halaman persetujuan Google OAuth dengan izin terbatas `gmail.readonly`.
   - Setelah menyetujui, user kembali ke `/profile` dengan status koneksi `Aktif`. Jika alamat Gmail tersebut sudah terhubung aktif di anggota keluarga lain dalam household yang sama, sistem menolak dengan pesan aman agar tidak terjadi duplikasi.
   - User dapat langsung memakai **Auto-Match Dompet** (otomatis cocokkan bank email ke dompet existing jika tidak ambigu), mengatur **Aturan Dompet per Bank** secara manual, memilih mode pencatatan (**Catat Otomatis jika yakin** atau **Selalu konfirmasi dulu**), serta opsional memilih dompet cadangan bila bank tidak dikenali.
3. **Email Slip Masuk (Real-time)**:
   - User melakukan pembayaran via bank/e-wallet -> email bukti transaksi masuk ke salah satu Gmail terhubung.
   - Sistem menerima sinyal email baru, menyaring email non-slip, lalu mengekstrak nominal, tanggal, merchant, tipe (`MONEY_IN` / `MONEY_OUT`), kategori, bank/sumber (`sourceInstitution`), dan opsional 4 digit terakhir rekening (`accountLast4`).
   - Sistem menentukan dompet tujuan melalui **Smart Wallet Routing 3 Lapis** dan memeriksa duplikat (termasuk lintas-anggota jika menuju dompet `SHARING`).
   - **Jalur A (Auto-Save)**: Jika mode Catat Otomatis aktif, dompet tujuan terpetakan jelas, field lengkap, confidence `>= 0.85`, mata uang IDR, dan bukan duplikat -> transaksi langsung dibuat (`source = GMAIL`) -> HP user menerima notifikasi *"Tercatat Rp50.000 · Kopi Kenangan (BCA). Ketuk untuk cek atau ubah."*
   - **Jalur B (Perlu Konfirmasi)**: Jika dompet ambigu (mis. punya 2 dompet BCA) / tidak dikenali, confidence `< 0.85`, dicurigai duplikat, mata uang non-IDR, atau mode Konfirmasi aktif -> disimpan sebagai draft `NEEDS_REVIEW` -> HP user menerima notifikasi *"1 slip baru perlu dicek · Mandiri Rp125.000. Ketuk untuk konfirmasi."*
4. **Tindak Lanjut & Auto-Learning dari Notifikasi HP**:
   - User mengetuk notifikasi **Tercatat Otomatis** -> PWA terbuka langsung ke `/transactions?highlight=<txId>` sehingga user bisa langsung cek, edit kategori/dompet, atau hapus (soft delete + undo 5 detik).
   - User mengetuk notifikasi **Perlu Konfirmasi** -> PWA terbuka ke `/transactions?gmailItem=<itemId>` dengan sheet form terisi otomatis -> user memilih dompet/koreksi bila perlu (termasuk mengubah jenis menjadi **Transfer** dengan memilih dompet asal & dompet tujuan jika slip merupakan pindah saldo antar dompet sendiri) -> untuk `Uang keluar` / `Uang masuk` dapat mencentang *"Ingat untuk transaksi [Bank / rekening *XXXX] berikutnya"* -> klik **Simpan Transaksi** atau **Abaikan**.
5. **Sinkronisasi Manual & Pemutusan Koneksi**:
   - User dapat menekan **Sinkronkan Sekarang** di `/profile` untuk menarik slip terbaru secara manual.
   - User dapat menjeda (`PAUSE`) atau **Putuskan Koneksi Gmail** kapan saja; token dicabut dari Google dan dihapus dari database. Transaksi yang sudah tercatat sebelumnya tetap aman di ledger.

---

## Behavior Detail

### AC-F9-1: Registrasi & Manajemen Notifikasi PWA (Web Push)
- **Kondisi**: User `APPROVED` membuka pengaturan Notifikasi HP di `/profile` pada browser yang mendukung Push API.
- **Yang terjadi**: User dapat mengaktifkan/menonaktifkan notifikasi per perangkat, mengatur preferensi notifikasi (slip tercatat otomatis & slip perlu konfirmasi), dan mengirim notifikasi uji coba.
- **Yang tidak boleh terjadi**: Meminta izin notifikasi secara otomatis saat halaman baru dibuka tanpa klik user (melanggar best practice browser & UX).

### AC-F9-2: Panduan Khusus iOS & Graceful Degradation
- **Kondisi**: User membuka dari iOS Safari yang belum di-install ke Home Screen, atau dari browser yang tidak mendukung Push API / memblokir izin.
- **Yang terjadi**: Menampilkan status jelas dalam bahasa awam (mis. langkah *Bagikan -> Tambah ke Layar Utama* di iOS, atau cara membuka blokir izin di pengaturan browser).
- **Yang tidak boleh terjadi**: Tombol mati tanpa penjelasan atau pesan error teknis mentah.

### AC-F9-3: OAuth Connect, Multi-Gmail & Pengaturan Koneksi
- **Kondisi**: User `APPROVED` menghubungkan akun Gmail via Google OAuth (`gmail.readonly`).
- **Yang terjadi**:
  - User dapat menghubungkan hingga **3 akun Gmail aktif** pada 1 akun Financial Diary.
  - Token akses & refresh disimpan terenkripsi di server.
  - Dalam satu household, **1 alamat Gmail yang sama hanya boleh aktif di 1 user**; percobaan menghubungkan email yang sudah aktif di anggota lain ditolak dengan pesan aman.
  - User dapat mengatur `autoSaveEnabled`, `fallbackWalletId` (opsional), aturan mapping dompet per bank (`gmail_wallet_rule`), jeda, atau putuskan koneksi per akun Gmail.
- **Yang tidak boleh terjadi**: Meminta scope tulis/hapus Gmail (`gmail.modify`/`gmail.send`), menyimpan token plaintext, mengekspose token ke client/log, atau mengizinkan 2 anggota household menghubungkan alamat Gmail yang sama secara bersamaan.

### AC-F9-4: Pre-filter Email Non-Slip
- **Kondisi**: Email baru masuk saat sinkronisasi webhook/manual/cron.
- **Yang terjadi**: Email dengan pola OTP, kode verifikasi, login alert, newsletter, atau promosi dilewati sebelum memanggil Gemini API. Hanya email kandidat slip/bukti transaksi dari bank, e-wallet, atau merchant yang diproses.
- **Yang tidak boleh terjadi**: Mengirim seluruh isi inbox user ke Gemini atau mencatat kode OTP sebagai nominal transaksi.

### AC-F9-5: Ekstraksi Terstruktur Fail-Closed
- **Kondisi**: Email kandidat slip (teks HTML/plain, atau lampiran PDF/gambar slip) diproses oleh parser.
- **Yang terjadi**: Gemini menghasilkan JSON terstruktur yang divalidasi ulang dengan Zod, termasuk `sourceInstitution` (mis. `BCA`, `Bank Mandiri`, `Bank Jago`, `GoPay`) dan opsional `accountLast4` (maks 4 digit terakhir rekening/kartu bila tercantum). Nominal IDR presisi hingga 2 desimal (`NUMERIC(18,2)`), tanggal memakai zona waktu `Asia/Jakarta`, kategori hanya dari daftar kanonik.
- **Yang tidak boleh terjadi**: Mengarang nominal/tanggal saat data tidak terbaca, menyimpan nomor rekening/kartu penuh; bila gagal/timeout, item ditandai `FAILED` tanpa membuat transaksi palsu.

### AC-F9-6: Smart Wallet Routing 3 Lapis & Aturan Auto-Save vs Perlu Konfirmasi
- **Kondisi**: Hasil ekstraksi dinyatakan `isFinancialSlip = true`.
- **Yang terjadi**:
  - Penentuan dompet dijalankan berurutan:
    1. **Lapis 1 (Aturan Eksplisit)**: Cocokkan ke `gmail_wallet_rule` milik user berdasarkan `(institutionKey + accountLast4)`, lalu `(institutionKey / senderDomain)` tanpa `accountLast4`.
    2. **Lapis 2 (Auto-Match Cerdas)**: Jika belum ada aturan eksplisit, cocokkan `sourceInstitution` ke dompet aktif yang boleh diakses user via `officialInstitution.normalizedName`, `customInstitution.normalizedName`, atau `wallet.name`. Auto-match berhasil **hanya jika cocok tepat 1 dompet**. Jika cocok `>1` dompet (mis. *BCA Pribadi* & *BCA Bersama*), routing dinyatakan **ambigu** -> wajib `NEEDS_REVIEW`.
    3. **Lapis 3 (Fallback)**: Jika tidak ada dompet yang cocok -> `NEEDS_REVIEW` secara default, atau gunakan `fallbackWalletId` bila user secara eksplisit mengaktifkan opsi dompet cadangan.
  - Auto-save menjadi `Transaction` (`source = GMAIL`) **hanya jika** semua syarat terpenuhi: `autoSaveEnabled = true`, dompet tujuan berhasil ditentukan tanpa ambigu & masih aktif (`archivedAt IS NULL`), `confidence >= 0.85`, mata uang `IDR`, `amountMinor > 0`, `occurredAt` valid & tidak di masa depan, kategori valid, dan **tidak terdeteksi duplikat**.
  - Jika salah satu syarat tidak terpenuhi -> status `NEEDS_REVIEW` (atau `DUPLICATE`) di antrean konfirmasi user.
- **Yang tidak boleh terjadi**: Menebak secara acak saat user memiliki >1 dompet dengan bank yang sama, auto-save dengan confidence rendah, dompet terarsip, atau duplikat tanpa konfirmasi user.

### AC-F9-7: Idempotensi & Deteksi Duplikat (Termasuk Lintas-Anggota pada Dompet Sharing)
- **Kondisi**: Webhook Google mengirim notifikasi duplikat untuk email yang sama, atau user menerima dua email berbeda (email bank + e-receipt toko), atau dua anggota keluarga menerima email notifikasi berbeda untuk transaksi yang sama pada dompet `SHARING`.
- **Yang terjadi**:
  - `gmailMessageId` yang sudah pernah diproses pada koneksi yang sama diabaikan secara idempoten.
  - Potensi duplikat (`sourceFingerprint`: nominal sama, tanggal dalam rentang ±1 hari, merchant/dompet cocok) dicek pada cakupan **`(householdId, resolvedWalletId)`** (khususnya mencakup transaksi anggota lain pada dompet `SHARING`).
  - Bila terdeteksi potensi duplikat -> **tidak auto-save**, ditandai `DUPLICATE` dan diarahkan ke *Perlu Konfirmasi*.
- **Yang tidak boleh terjadi**: Satu transaksi tercatat dua kali otomatis di ledger pribadi maupun dompet `SHARING`.

### AC-F9-8: Pengiriman Notifikasi Push & Deep-Link
- **Kondisi**: Transaksi baru tercatat otomatis (`AUTO_SAVED`) atau draft baru butuh konfirmasi (`NEEDS_REVIEW` / `DUPLICATE`), atau koneksi Gmail perlu login ulang (`REAUTH_REQUIRED`).
- **Yang terjadi**: Server mengirim Web Push ke semua perangkat aktif milik user tersebut (sesuai preferensi notifikasi). Mengetuk notifikasi membuka langsung halaman/item terkait di PWA.
- **Yang tidak boleh terjadi**: Mengirim notifikasi email user A ke perangkat anggota keluarga B, atau menampilkan saldo/informasi sensitif berlebih di lock screen (cukup ringkasan nominal + merchant/bank).

### AC-F9-9: Review, Edit, Konfirmasi Transfer, Auto-Learning Mapping, Abaikan & Soft Delete
- **Kondisi**: User membuka daftar slip `NEEDS_REVIEW` / `DUPLICATE` di `/transactions` atau mengetuk transaksi hasil `AUTO_SAVED`.
- **Yang terjadi**:
  - Untuk `NEEDS_REVIEW` / `DUPLICATE`:
    - User bisa memilih jenis transaksi `Uang keluar` (`MONEY_OUT`), `Uang masuk` (`MONEY_IN`), atau `Transfer` (`TRANSFER`, untuk pindah saldo / top-up antar dompet sendiri).
    - Untuk `MONEY_OUT` / `MONEY_IN`: user bisa edit field, memilih dompet tujuan (dengan saran cepat jika sebelumnya ambigu), opsional mencentang **"Ingat aturan dompet ini untuk transaksi [Bank / *XXXX] berikutnya"** (menyimpan `gmail_wallet_rule`), lalu simpan (`CONFIRMED`) atau abaikan (`SKIPPED`).
    - Untuk `TRANSFER`: user memilih **Dompet asal** (`fromWalletId`) dan **Dompet tujuan** (`toWalletId`, harus berbeda dan keduanya aktif serta dapat diakses user). Sistem melakukan **pre-fill arah berdasarkan slip**:
      - Jika slip terbaca sebagai **keluar / debit (`MONEY_OUT`)**, dompet dari slip otomatis terisi sebagai **Dompet asal (`fromWalletId`)** dan user memilih **Dompet tujuan (`toWalletId`)**.
      - Jika slip terbaca sebagai **masuk / kredit (`MONEY_IN`)**, dompet dari slip otomatis terisi sebagai **Dompet tujuan (`toWalletId`)** dan user memilih **Dompet asal (`fromWalletId`)**.
      - Kedua field tetap dapat diubah user sebelum simpan; jika dompet dari slip ambigu (>1 dompet bank sama), saran cepat (quick-pick) mengisi sisi dompet sesuai arah slip.
      - Konfirmasi membuat 2 leg transaksi berpasangan (`transfer_group_id` sama, net-zero terhadap pengeluaran/pemasukan) dengan `source = GMAIL`; opsi auto-learning rule tidak diterapkan karena `TRANSFER` tidak pernah di-auto-save.
  - Untuk transaksi `AUTO_SAVED`: user bisa edit atau hapus via mekanisme soft delete + undo toast 5 detik seperti transaksi biasa.
- **Yang tidak boleh terjadi**: Hard delete pada tabel `transaction`, auto-save `TRANSFER` tanpa konfirmasi user, atau `TRANSFER` dengan dompet asal dan tujuan yang sama.

### AC-F9-10: Isolasi Privasi & Pencabutan Akses
- **Kondisi**: Anggota household lain (termasuk Owner) mencoba mengakses API integrasi Gmail, item sinkronisasi, atau subscription push milik user lain; atau keanggotaan user dicabut (`REVOKED`).
- **Yang terjadi**:
  - Request lintas user mengembalikan 404/403 tanpa membocorkan eksistensi data.
  - Jika membership user menjadi `REVOKED`/`DECLINED`, webhook/cron berhenti memproses Gmail user tersebut dan tidak membuat transaksi baru.
- **Yang tidak boleh terjadi**: Kebocoran subjek/pengirim email antar anggota keluarga atau pencatatan transaksi oleh user yang sudah dicabut aksesnya.

---

## Edge Case

- **Token OAuth expired/revoked (`invalid_grant`, termasuk batas 7 hari pada mode Testing Google OAuth)** -> Koneksi berpindah ke status `REAUTH_REQUIRED`, sinkronisasi dihentikan sementara, user menerima 1 notifikasi PWA untuk menyambungkan ulang Gmail (tidak spam berulang).
- **Dompet target pada rule atau fallback diarsipkan user** -> Auto-save otomatis turun menjadi `NEEDS_REVIEW` sampai user memperbarui aturan dompet atau memilih dompet aktif yang baru.
- **User memiliki >1 dompet dari bank yang sama (mis. BCA Pribadi & BCA Bersama)** -> Auto-match tidak menebak; item masuk `NEEDS_REVIEW` dengan saran cepat kedua dompet tersebut. Jika email memuat 4 digit terakhir rekening (`accountLast4`), user dapat menyimpannya sebagai rule agar transaksi berikutnya otomatis terpisah dengan tepat.
- **Dua anggota household mencoba menghubungkan alamat Gmail yang sama** -> Koneksi kedua ditolak saat OAuth callback dengan pesan aman (*"Alamat Gmail ini sudah terhubung aktif di rumah tangga Anda."*).
- **User mencoba menghubungkan akun Gmail ke-4** -> Ditolak dengan pesan batas maksimal 3 akun Gmail aktif per pengguna; user perlu memutuskan salah satu akun lama terlebih dahulu.
- **Subscription Push mengembalikan HTTP `404` / `410 Gone`** -> Server menandai `PushSubscription.revokedAt = now()` secara otomatis agar tidak terus mengirim ke endpoint mati.
- **Email slip memakai mata uang asing (USD/SGD/EUR)** -> Masuk ke `NEEDS_REVIEW` dengan catatan mata uang asli agar user dapat mengonfirmasi nominal Rupiah akhirnya.
- **Lonjakan banyak email sekaligus (mis. saat pertama connect)** -> Sinkronisasi awal hanya mengambil email baru **setelah** waktu koneksi (atau maksimal 10 email terakhir dalam 24 jam terakhir bila user menekan sync manual) agar tidak menghabiskan kuota Gemini free tier dan tidak membanjiri notifikasi HP.
- **Gemini rate-limited (HTTP 429) atau timeout** -> Mengikuti model chain fallback ADR-003; bila tetap gagal, item disimpan `FAILED` dan bisa dicoba ulang manual oleh user tanpa data palsu.
- **User mengaktifkan notifikasi di 2 perangkat (HP & tablet)** -> Keduanya menerima notifikasi; menonaktifkan di 1 perangkat hanya mencabut perangkat tersebut.

---

## Constraint Bisnis

- **Free-Tier Only (ADR-007)**: Harus berjalan di Vercel Hobby + Neon Free + Gemini Free + GCP Pub/Sub Free Tier + Web Push VAPID tanpa layanan berbayar.
- **Aturan Uang & Tanggal**: Nominal `NUMERIC(18,2)` IDR, tanggal kalender `Asia/Jakarta` (date-only -> 12:00 WIB), tidak ada `TRANSFER` otomatis; `TRANSFER` hanya dapat dibuat lewat konfirmasi manual user di sheet konfirmasi slip Gmail dengan memilih dompet asal dan dompet tujuan yang berbeda.
- **Amandemen Aturan Auto-Save**: Khusus fitur ini (`source = GMAIL`), auto-save diperbolehkan hanya jika user mengaktifkannya secara eksplisit dan semua syarat AC-F9-6 terpenuhi. Aturan OCR foto struk (`source = OCR`) tetap wajib lewat Review Form.
- **Soft Delete**: Transaksi hasil Gmail tetap tunduk pada aturan soft delete (ADR-005).

---

## Out of Scope

- Membaca penyedia email selain Gmail (Outlook, Yahoo, IMAP custom).
- Menghapus, membalas, atau memberi label pada email di Gmail user (izin tetap read-only).
- Mengimpor seluruh arsip email lama berbulan-bulan ke belakang (gunakan fitur *Kejar Catatan* / impor mutasi bank untuk data historis).
- Aplikasi mobile native (Android APK / iOS App Store) — notifikasi menggunakan standar PWA Web Push.
- Mengirim notifikasi ke anggota keluarga lain atas email pribadi user.
