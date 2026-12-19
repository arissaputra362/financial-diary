# ADR-009: Integrasi Gmail Read-Only via OAuth 2.0 + GCP Pub/Sub Push & Daily Watch Renewal

**Status:** Proposed
**Tanggal:** 2026-12-15 · **Engineer:** Developer

## Konteks

Financial Diary berjalan di **Vercel Hobby (free tier)** dan **Neon free tier** (ADR-007), yang tidak menyediakan background worker always-on dan membatasi Vercel Cron maksimal **1x/hari**. Pengguna membutuhkan pencatatan otomatis slip transaksi dari email Gmail secara mendekati real-time (dalam hitungan detik/menit) sekaligus tetap gratis dijalankan, aman menyimpan token OAuth, dan hemat kuota Gemini API.

## Keputusan

Gunakan **Gmail REST API langsung via `fetch`** (tanpa SDK `googleapis` yang berat) dengan scope minimum **`gmail.readonly`**, enkripsi token **AES-256-GCM** di PostgreSQL, pemicu real-time melalui **Gmail `users.watch()` -> Google Cloud Pub/Sub Push Webhook**, serta **1 Vercel Cron harian** untuk memperbarui `watch` (berlaku 7 hari) dan *catch-up sync*.

## Alasan & Alternatif

- **Dipilih karena:**
  - Pub/Sub Push memberi latensi real-time (detik) di atas arsitektur serverless Vercel Hobby tanpa perlu polling tiap menit.
  - GCP Pub/Sub memiliki free tier 10 GB/bulan (biaya efektif $0 untuk pemakaian keluarga).
  - Memanggil Gmail REST API dengan `fetch` + `jose` menjaga ukuran bundle serverless tetap kecil dan cold start cepat.
  - Pemisahan pre-filter rule-based sebelum Gemini menjaga konsumsi token Gemini tetap sangat rendah.
- **Alternatif A — Polling via Vercel Cron setiap 5 menit (tidak dipilih):** Tidak didukung di Vercel Hobby (maksimal 1x/hari).
- **Alternatif B — External cron service + polling periodik (tidak dipilih):** Menambah latensi (tidak real-time saat transaksi terjadi) dan menambah ketergantungan layanan luar yang terus memukul API Gmail meski tidak ada email baru.
- **Alternatif C — Email Forwarding ke inbound webhook (tidak dipilih untuk fase ini):** Memerlukan domain custom + layanan inbound SMTP (mis. Cloudflare Email Routing / Postmark) dan meminta user mengatur filter forwarding manual di Gmail. Dapat dipertimbangkan di masa depan sebagai fallback jika user enggan memakai Google OAuth.

## Trade-off

- **Positif:** Real-time, nol biaya bulanan, minimum privilege (`gmail.readonly`), bundle ringan, kompatibel dengan Vercel Hobby.
- **Negatif:**
  - Membutuhkan setup awal di Google Cloud Console (OAuth Client + Pub/Sub Topic & Push Subscription).
  - Scope `gmail.readonly` adalah **Restricted Scope** Google. Selama OAuth Consent Screen berada di mode **Testing** (untuk pemakaian pribadi/keluarga <= 100 test users), refresh token Google kedaluwarsa tiap **7 hari** sehingga user perlu 1-tap reconnect (dimitigasi dengan status `REAUTH_REQUIRED` + notifikasi PWA).

## Detail Implementasi (kontrak)

- **Scope OAuth:** Hanya `https://www.googleapis.com/auth/gmail.readonly` + `openid email` (untuk mengidentifikasi `gmailEmail` pemilik koneksi). Wajib `access_type=offline&prompt=consent` saat connect pertama agar mendapat `refresh_token`.
- **Anti-CSRF OAuth State:** `state` ditandatangani HMAC/JWT (`jose`) dengan TTL 10 menit, mengikat `userId` dan `householdId` dari session aktif.
- **Enkripsi Token at Rest:** `access_token` dan `refresh_token` dienkripsi memakai **AES-256-GCM** (`iv` acak 12 byte + auth tag 16 byte) dengan kunci server-only `GMAIL_TOKEN_ENCRYPTION_KEY` (32 byte base64). Plaintext token dilarang ditulis ke DB atau log.
- **Verifikasi Webhook Pub/Sub (`POST /api/webhooks/gmail`):**
  - Dikecualikan dari cookie gate di `proxy.ts`, tetapi wajib memverifikasi **Google OIDC Bearer JWT** pada header `Authorization` (validasi signature via Google JWKS `jose`, `aud === GMAIL_WEBHOOK_AUDIENCE`, `email === GMAIL_PUBSUB_SA_EMAIL`, `email_verified === true`).
  - Mengembalikan HTTP `200` setelah diproses (atau `204` jika user tidak ditemukan/koneksi nonaktif agar Pub/Sub tidak retry tanpa henti).
- **Cron Maintenance (`GET /api/cron/gmail-maintenance`):**
  - Dijadwalkan harian via `vercel.json` (`0 2 * * *`).
  - Wajib memverifikasi `Authorization: Bearer ${CRON_SECRET}` (timing-safe compare).
  - Memperbarui `users.watch()` untuk koneksi dengan `watchExpiration < now() + 48 jam` dan membersihkan metadata `gmail_sync_item` lama (> 90 hari).
- **Multi-Gmail & Anti-Duplikat Household:** Satu user dapat memiliki maksimal **3 koneksi Gmail aktif** (`UNIQUE(user_id, gmail_email)`). Untuk mencegah duplikasi pada dompet `SHARING`, ditambahkan partial unique index raw SQL `UNIQUE(household_id, gmail_email) WHERE status <> 'DISCONNECTED'` sehingga alamat Gmail yang sama tidak bisa aktif di dua anggota keluarga sekaligus.
- **Data Minimization:** Isi raw HTML/body email dan nomor rekening/kartu penuh tidak pernah disimpan di DB. Hanya metadata minimal (`gmailMessageId`, `sender`, `subject`, `receivedAt`), opsional `accountLast4` (4 digit terakhir saja untuk disambiguasi multi-rekening), `sourceFingerprint`, dan `extractedJson` tervalidasi Zod.
- **Isolasi Tenant & User:** Semua query `gmail_connection`, `gmail_wallet_rule`, dan `gmail_sync_item` pada route user wajib scoped ke `(householdId, userId)` dari session; Owner pun tidak bisa membaca data Gmail anggota lain. Deteksi duplikat transaksi pada dompet `SHARING` hanya membandingkan fingerprint di tabel `transaction` pada `(householdId, walletId)` tanpa mengekspos detail email anggota lain.

## Referensi

- `docs/spec/feat-gmail-auto-sync.md` — AC-F9-3 s.d. AC-F9-10
- `docs/adr/ADR-002-auth-jwt-session.md` — Auth & `proxy.ts` split
- `docs/adr/ADR-003-gemini-structured-output.md` — Model chain & Zod fail-closed
- `docs/adr/ADR-007-free-tier-deployment.md` — Batasan Vercel Hobby & Neon Free
