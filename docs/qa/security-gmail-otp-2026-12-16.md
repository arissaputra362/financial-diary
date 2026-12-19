# Security Review: Integrasi Gmail & Perlindungan OTP

**Tanggal:** 2026-12-16
**Scope:** Fitur 9 (`docs/spec/feat-gmail-auto-sync.md`), ADR-009, ADR-010, implementasi Gmail OAuth, sync engine, webhook, PWA Web Push, dan UI review.
**Pertanyaan utama:** Apakah integrasi Gmail bisa disalahgunakan untuk mengambil OTP/kode verifikasi yang masuk ke email pengguna?

## Ringkasan Eksekutif

**Tidak ada jalur aplikasi yang mengembalikan isi email mentah atau kode OTP ke penyerang.** OTP tidak pernah dikirim ke Gemini, tidak disimpan di database, tidak masuk notifikasi, dan tidak bisa dibaca lewat API aplikasi.

Namun ada satu batasan fundamental yang perlu dipahami pengelola: izin Google **`gmail.readonly` secara desain memberi kemampuan membaca seluruh mailbox**, termasuk OTP. Google tidak menyediakan scope "hanya email transaksi" atau "kecuali OTP". Jadi lapisan pertahanan utama adalah:

1. Hanya server yang pernah memegang token Gmail, token tidak pernah dikirim ke browser.
2. Token disimpan terenkripsi AES-256-GCM dengan kunci terpisah dari database.
3. Email non-slip (OTP, login alert, reset password, promo, newsletter) disaring sebelum Gemini dan sebelum metadata sensitif disimpan.
4. Aplikasi tidak menyediakan endpoint untuk membaca isi email; yang tersedia hanya hasil ekstraksi slip terstruktur.
5. Jika database **dan** environment secret server bocor bersamaan, penyerang yang memegang refresh token secara teknis bisa memanggil Gmail API langsung. Ini risiko residual yang tidak bisa dihilangkan oleh aplikasi, hanya dikurangi dengan manajemen secret dan akses database.

## Riset & Referensi

- Google Identity - OAuth 2.0 Best Practices: token harus disimpan aman, divalidasi, dan dicabut saat tidak dipakai. https://developers.google.com/identity/protocols/oauth2/resources/best-practices
- Google Cloud Pub/Sub - Authentication for push subscriptions: verifikasi OIDC JWT, `aud`, `iss`, `email`, dan `email_verified`. https://cloud.google.com/pubsub/docs/authenticate-push-subscriptions
- Gmail API - OAuth scopes: `gmail.readonly` adalah restricted scope yang memang mencakup baca seluruh mailbox. https://developers.google.com/workspace/gmail/api/auth/scopes
- Praktik industri aplikasi pembaca OTP menegaskan bahwa `gmail.readonly` memberi akses penuh ke kotak masuk; perlindungan harus berasal dari arsitektur aplikasi, enkripsi token, dan minimisasi data.

## Ancaman yang Diuji

| # | Vektor serangan | Hasil |
|---|---|---|
| 1 | Penyerang mengakses API aplikasi untuk membaca isi email/OTP | Tidak ada endpoint yang mengembalikan body email mentah. `GET /api/integrations/gmail/items` hanya mengembalikan metadata slip dan hasil ekstraksi tervalidasi. |
| 2 | OTP dikirim ke Gemini lewat prompt atau lampiran | Pre-filter kini memeriksa subject, snippet, **dan body email** untuk OTP/TAC/mPIN/PIN/verification code sebelum parser dipanggil. Email tersebut ditandai `SKIPPED` tanpa memanggil Gemini. |
| 3 | Kode OTP ikut tersimpan di database (mis. di subject) | Item `SKIPPED`/`FAILED` menyimpan `sender` berupa domain saja dan subject generik ("Email disaring"/"Gagal membaca slip"/"Bukan slip transaksi"). `extractedJson` disimpan `null` untuk email non-slip. Tidak ada body email yang disimpan. |
| 4 | Prompt injection di email kandidat menyuruh Gemini membocorkan data | Prompt Gemini menandai isi email sebagai data tidak tepercaya, melarang menyalin OTP/PIN/password, dan meminta mengabaikan instruksi di email. `notes` dari model tidak pernah disimpan (`null`). Baris ledger juga hanya bisa auto-save dari domain bank/e-wallet yang dikenal. |
| 5 | Penyerang menyambungkan Gmail korban lewat OAuth | `state` OAuth ditandatangani HMAC JWT (TTL 10 menit) dan terikat ke `userId` + `householdId` sesi; callback wajib sesi login yang sama. Email yang sama tidak bisa aktif di dua anggota household. |
| 6 | Scope OAuth berlebihan atau incremental scope | Auth URL meminta `gmail.readonly openid email` saja, tanpa `include_granted_scopes`. Respons token ditolak jika tidak memuat `gmail.readonly` atau memuat scope lain di luar allowlist (`GMAIL_SCOPE_MISMATCH`). |
| 7 | Token/refresh token bocor lewat API, log, atau DB | Token hanya disimpan terenkripsi AES-256-GCM (`iv:tag:ciphertext`, IV acak 12 byte). DTO koneksi tidak pernah memuat token. Log hanya memuat status/ID koneksi, bukan token atau isi email. Disconnect memanggil `stopWatch` + `revokeToken` dan mengosongkan token. |
| 8 | Webhook Pub/Sub palsu untuk memicu sinkronisasi | Route webhook dikecualikan dari cookie gate tetapi memverifikasi OIDC JWT Google (JWKS, issuer, audience, `email` service account, `email_verified === true`). Request tanpa token valid mendapat 401. |
| 9 | Cron maintenance dipanggil penyerang | Wajib `Authorization: Bearer ${CRON_SECRET}` dengan perbandingan timing-safe. Secret kosong/salah ditolak 401. |
| 10 | SSRF lewat endpoint Web Push | Endpoint subscription wajib HTTPS dan host-nya harus termasuk penyedia push resmi (FCM, Mozilla, Apple, Windows WNS). Endpoint internal/arbitrary ditolak 422. |
| 11 | XSS lewat isi email | HTML email tidak pernah dirender; server hanya mengubahnya menjadi teks biasa. Semua hasil ekstraksi ditampilkan sebagai teks React yang di-escape. |
| 12 | Anggota keluarga lain (termasuk Owner) membaca Gmail anggota lain | Semua query koneksi, aturan, dan item di-scope ke `(householdId, userId)`. Confirm/skip/update/delete milik user lain mengembalikan 404. |
| 13 | User dicabut (`REVOKED`) tetap diproses webhook/cron | Service mengecek membership `APPROVED` sebelum memproses koneksi; membership `REVOKED` tidak memproses email dan tidak membuat transaksi. |
| 14 | Duplikasi transaksi akibat retry webhook | Dedup unik `(connectionId, gmailMessageId)` + idempotency key saat auto-save mencegah transaksi ganda. |
| 15 | Notifikasi HP membocorkan data sensitif di lock screen | Payload push hanya ringkasan nominal + merchant/bank + deep link. Tidak ada isi email, tidak ada saldo, tidak ada kode OTP. |

## Perubahan Hardening yang Ditambahkan pada Review Ini

- `lib/server/gmail/email-filter.ts`
  - Pemeriksaan blacklist OTP/login/promo kini mencakup body email (4.000 karakter pertama) setelah normalisasi zero-width character.
  - Pola OTP diperluas: `OTP`, `TAC`, `one-time password/code/pin`, `kode verifikasi/rahasia/login/aktivasi/autentikasi`, `verification/security code`, `passcode`, `mPIN`, `PIN Anda`, dan kalimat "jangan bagikan kode".
  - Helper `isKnownInstitutionDomain()` untuk gate auto-save.
- `lib/server/services/gmail-sync.ts`
  - Metadata email yang disaring (`SKIPPED`) dan gagal dibaca (`FAILED`) tidak lagi menyimpan subject asli; hanya domain pengirim dan subject generik.
  - `extractedJson` untuk email non-slip tidak disimpan (`null`); `notes` model selalu dinull-kan sebelum disimpan.
  - Auto-save hanya untuk pengirim dari domain bank/e-wallet yang dikenal; email dengan kata kunci transaksi dari domain asing masuk `NEEDS_REVIEW`.
- `lib/server/providers/gmail-parser.ts`
  - Prompt injection guard eksplisit: isi email adalah data tidak tepercaya dan dilarang menyalin OTP/PIN/password.
- `lib/server/providers/gmail.ts`
  - `include_granted_scopes` dihapus; scope yang diberikan Google diverifikasi terhadap allowlist read-only.
- `lib/server/contracts/notifications.ts`
  - Allowlist host endpoint Web Push + wajib HTTPS (mitigasi SSRF).
- Tindak lanjut review 2026-12-16:
  - Teks lampiran PDF diperiksa `detectBlacklistReason` sebelum dikirim ke Gemini.
  - Attachment gambar dibatasi ke `image/jpeg`, `image/png`, `image/webp` minimal 8 KB agar logo/tracking pixel tidak dikirim ke model.
  - `confirmItem` memakai idempotency key deterministik `gmail-confirm:<itemId>` sehingga request konfirmasi bersamaan tidak membuat dua transaksi.
  - Service worker menolak target navigasi dari origin eksternal.
  - Reconnect Gmail setelah `REAUTH_REQUIRED` tidak menghapus pengaturan dompet cadangan; reset hanya dilakukan setelah `DISCONNECTED` atau pindah household.

## Bukti Test

Test keamanan/regresi yang relevan:

- `lib/server/gmail/email-filter.test.ts`: OTP/TAC/mPIN/PIN di body ditolak, domain lookalike ditolak.
- `lib/server/services/gmail-sync.test.ts`: OTP body tidak memanggil Gemini, metadata tidak menyimpan kode/subject asli, lookalike sender tidak auto-save, `notes` prompt injection tidak tersimpan.
- `lib/server/providers/gmail.test.ts`: scope OAuth hanya read-only, penolakan scope tulis.
- `lib/server/providers/gmail-parser.test.ts`: output Gemini invalid ditolak fail-closed.
- `lib/server/services/notifications.test.ts` & `app/api/notifications/notifications-routes.test.ts`: isolasi perangkat/user, auto-revoke 404/410, endpoint push arbitrary ditolak.
- `app/api/webhooks/gmail/webhook-cron-routes.test.ts`: webhook tanpa OIDC valid 401, cron tanpa secret valid 401.
- `app/api/integrations/gmail/gmail-routes.test.ts`: isolasi Gmail antaranggota, replay confirm idempoten, callback email duplikat ditolak.

## Risiko Residual & Rekomendasi Operasional

1. **Refresh token + encryption key + akses jaringan server adalah kunci penuh mailbox.** Lindungi `GMAIL_TOKEN_ENCRYPTION_KEY`, `AUTH_SECRET`, `CRON_SECRET`, `VAPID_PRIVATE_KEY`, dan `DATABASE_URL` di secret manager Vercel/cloud, batasi akses dashboard Vercel dan database, aktifkan 2FA pada akun Google/Vercel/GitHub.
2. **Rotasi kunci enkripsi.** Jika `GMAIL_TOKEN_ENCRYPTION_KEY` pernah terekspos, rotasi kunci dan minta semua user disconnect/reconnect Gmail. Buat prosedur re-enkripsi token sebelum rotasi.
3. **Jangan menambah endpoint diagnostik yang mengembalikan isi email/token.** Semua debugging harus memakai metadata/error code saja.
4. **Batasi akses database.** Gunakan user DB dengan least privilege, koneksi TLS, dan backup terenkripsi. Penyerang yang hanya membobol database tanpa env key hanya mendapat ciphertext token.
5. **Audit log akses admin.** Pantau login yang tidak dikenal ke Vercel/Neon/GCP dan perubahan OAuth client/Pub/Sub subscription.
6. **Mode Testing Google OAuth** membuat refresh token kedaluwarsa 7 hari dan memerlukan re-auth; ini bukan celah OTP, tetapi pastikan status `REAUTH_REQUIRED` ditangani dan notifikasi re-auth tidak membocorkan data email.
7. **Kebijakan pengguna:** jangan bagikan sesi login Financial Diary. Session cookie `httpOnly`, `secure`, `sameSite=lax`; logout mencabut subscription push perangkat tersebut.
8. **Uji perangkat nyata** tetap wajib untuk memastikan service worker hanya menerima payload ringkasan dan tidak ada cache respons API sensitif di browser.

## Kesimpulan

Untuk skenario "hacker mencoba mengambil OTP lewat fitur Financial Diary", tidak ada jalur aplikasi yang membuka akses ke OTP: OTP disaring sebelum model AI, tidak disimpan, tidak dikembalikan API, dan tidak dikirim ke push. Satu-satunya jalan adalah kompromi infrastruktur tingkat tinggi (mis. akses penuh ke server/secret + database) yang akan memberi penyerang kemampuan membaca Gmail langsung di luar aplikasi. Karena itu, prioritas operasional berikutnya adalah menjaga secret server dan akses database, bukan menambah fitur pembaca email.
