# Dev Plan: Sinkronisasi Email Slip Gmail & Notifikasi PWA (Fitur 9)

**Developer:** Agent Dev · **Tanggal:** 2026-12-15 · **Status:** Draft — menunggu approval PM
**Spec:** `docs/spec/feat-gmail-auto-sync.md`
**PRD:** `docs/PRD.md#fitur-9-sinkronisasi-email-slip-gmail--notifikasi-pwa`
**Mockup UI:** `docs/design/gmail-pwa-mockup.html`
**ADR terkait:** `ADR-002`, `ADR-003`, `ADR-005`, `ADR-006`, `ADR-007`, `ADR-009` (Proposed), `ADR-010` (Proposed)

---

## 1. Ringkasan Teknis

Fitur ini menambahkan dua kapabilitas yang saling terhubung mengikuti arsitektur **Route Handler -> Service -> Repository -> Prisma Model** (ADR-006):
1. **Notifikasi HP (PWA Web Push)**: Service Worker minimal (`public/sw.js`) + `web-push` (VAPID) + tabel `push_subscription` per perangkat user.
2. **Sinkronisasi Email Slip Gmail**: OAuth 2.0 read-only (`gmail.readonly`) dengan token terenkripsi AES-256-GCM di `gmail_connection`, pemicu real-time via **Gmail Watch + GCP Pub/Sub Push Webhook** (`POST /api/webhooks/gmail`), **1 Vercel Cron harian** untuk perpanjangan watch & catch-up (`GET /api/cron/gmail-maintenance`), pre-filter email bank/e-wallet Indonesia, ekstraksi Gemini Structured Output + Zod fail-closed (reuse `model-chain.ts` & `unpdf`), dedup fingerprint (reuse `imports/fingerprint.ts`), lalu auto-save ke `Transaction` (`source = GMAIL`) atau antrean `gmail_sync_item` (`NEEDS_REVIEW`) disertai notifikasi Web Push ke HP.

---

## 2. Schema Database (`prisma/schema.prisma`)

### Perubahan Enum Existing
- `TransactionSource`: tambah `GMAIL` -> `MANUAL | OCR | IMPORT | GMAIL`.

### Enum Baru
- `GmailConnectionStatus`: `ACTIVE | PAUSED | REAUTH_REQUIRED | DISCONNECTED`
- `GmailSyncItemStatus`: `AUTO_SAVED | NEEDS_REVIEW | CONFIRMED | SKIPPED | DUPLICATE | FAILED`

### Tabel 1: `gmail_connection`

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| `id` | `uuid` | PK (`@default(uuid())`) | |
| `household_id` | `uuid` | FK -> `household.id` (RESTRICT) | Tenant scope |
| `user_id` | `uuid` | FK -> `user.id` (RESTRICT) | Pemilik koneksi (maks 3 aktif per user) |
| `gmail_email` | `varchar(255)` | NOT NULL | Alamat Gmail terhubung (lowercase) |
| `access_token_enc` | `text` | NOT NULL | AES-256-GCM (`iv:tag:ciphertext` base64) |
| `refresh_token_enc` | `text` | NOT NULL | AES-256-GCM |
| `token_expires_at` | `timestamptz` | NOT NULL | Expiry access token |
| `status` | `GmailConnectionStatus` | NOT NULL, default `ACTIVE` | |
| `fallback_wallet_id` | `uuid` | Nullable, FK -> `wallet.id` (RESTRICT) | Dompet cadangan opsional bila bank tidak dikenali |
| `use_fallback_wallet` | `boolean` | NOT NULL, default `false` | Default `false` (masuk `NEEDS_REVIEW` bila tidak cocok) |
| `auto_save_enabled` | `boolean` | NOT NULL, default `true` | Toggle user |
| `auto_save_min_confidence` | `decimal(4,3)` | NOT NULL, default `0.850` | Threshold auto-save |
| `last_history_id` | `varchar(64)` | Nullable | Cursor `users.history.list` Gmail |
| `watch_expiration` | `timestamptz` | Nullable | Batas berlaku `users.watch` (7 hari) |
| `last_synced_at` | `timestamptz` | Nullable | Terakhir sinkron berhasil |
| `last_error_code` | `varchar(64)` | Nullable | Kode error terakhir (mis. `GMAIL_REAUTH_REQUIRED`) |
| `reauth_notified_at` | `timestamptz` | Nullable | Cegah spam notifikasi re-auth |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, `@updatedAt` | |

- Index & Raw SQL Constraint:
  - `@@unique([userId, gmailEmail])` — user dapat menghubungkan hingga 3 akun Gmail berbeda (enforced di service).
  - **Raw SQL partial unique index**: `CREATE UNIQUE INDEX gmail_connection_household_active_email_uidx ON gmail_connection (household_id, gmail_email) WHERE status <> 'DISCONNECTED';` — mencegah 2 anggota keluarga menghubungkan alamat Gmail yang sama secara aktif.
  - `@@index([gmailEmail, status])` — lookup cepat saat webhook Pub/Sub masuk membawa `emailAddress`.
  - `@@index([status, watchExpiration])` — query cepat untuk cron renewal harian.

### Tabel 1b: `gmail_wallet_rule`

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| `id` | `uuid` | PK (`@default(uuid())`) | |
| `household_id` | `uuid` | FK -> `household.id` (RESTRICT) | Tenant scope |
| `user_id` | `uuid` | FK -> `user.id` (RESTRICT) | Pemilik aturan (privat per user) |
| `institution_key` | `varchar(80)` | NOT NULL | Nama institusi ternormalisasi (mis. `bca`, `bank mandiri`, `gopay`) |
| `sender_domain` | `varchar(120)` | Nullable | Opsional domain pengirim (mis. `bca.co.id`) |
| `account_last4` | `varchar(4)` | Nullable | Opsional 4 digit terakhir rekening/kartu untuk disambiguasi multi-rekening |
| `target_wallet_id` | `uuid` | FK -> `wallet.id` (RESTRICT) | Dompet tujuan |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, `@updatedAt` | |

- Index & Raw SQL Constraint:
  - **Raw SQL unique expression**: `CREATE UNIQUE INDEX gmail_wallet_rule_user_match_uidx ON gmail_wallet_rule (user_id, institution_key, COALESCE(account_last4, ''));` — satu aturan unik per `(user, bank, accountLast4)`.
  - `@@index([householdId, userId, institutionKey])` — lookup cepat saat routing email masuk.

### Tabel 2: `gmail_sync_item`

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| `id` | `uuid` | PK (`@default(uuid())`) | |
| `connection_id` | `uuid` | FK -> `gmail_connection.id` (RESTRICT) | |
| `household_id` | `uuid` | FK -> `household.id` (RESTRICT) | Tenant scope |
| `user_id` | `uuid` | FK -> `user.id` (RESTRICT) | Pemilik privat (strict per user) |
| `gmail_message_id` | `varchar(128)` | NOT NULL | ID pesan Gmail |
| `gmail_thread_id` | `varchar(128)` | Nullable | ID thread Gmail |
| `received_at` | `timestamptz` | NOT NULL | Waktu email diterima |
| `sender` | `varchar(255)` | NOT NULL | Header `From` (terpotong maks 255) |
| `subject` | `varchar(255)` | NOT NULL | Header `Subject` (terpotong maks 255) |
| `status` | `GmailSyncItemStatus` | NOT NULL | |
| `extracted_json` | `jsonb` | Nullable | Hasil ekstraksi tervalidasi Zod |
| `detected_institution_key` | `varchar(80)` | Nullable | Kunci bank/e-wallet terdeteksi (mis. `bca`, `jago`) |
| `detected_account_last4` | `varchar(4)` | Nullable | Opsional 4 digit terakhir rekening/kartu |
| `resolved_wallet_id` | `uuid` | Nullable, FK -> `wallet.id` (RESTRICT) | Dompet hasil Smart Routing (jika unik) |
| `routing_reason` | `varchar(40)` | Nullable | `RULE_EXACT \| RULE_INSTITUTION \| AUTO_MATCH_UNIQUE \| AMBIGUOUS_MULTIPLE_WALLETS \| UNMATCHED \| FALLBACK` |
| `confidence` | `decimal(4,3)` | Nullable | Skor keyakinan 0..1 |
| `source_fingerprint` | `varchar(64)` | Nullable | SHA-256 fingerprint untuk deteksi duplikat |
| `transaction_id` | `uuid` | Nullable, FK -> `transaction.id` (RESTRICT) | Link ke transaksi jika `AUTO_SAVED`/`CONFIRMED` |
| `duplicate_of_transaction_id` | `uuid` | Nullable, FK -> `transaction.id` (RESTRICT) | Referensi transaksi existing jika `DUPLICATE` |
| `error_code` | `varchar(64)` | Nullable | Jika `FAILED` |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, `@updatedAt` | |

- Index:
  - `@@unique([connectionId, gmailMessageId])` — idempotensi absolut per pesan Gmail.
  - `@@index([householdId, userId, status, receivedAt(sort: Desc)])` — daftar antrean `NEEDS_REVIEW` dan riwayat user.
  - `@@index([createdAt])` — purge retensi > 90 hari di cron harian.

### Tabel 3: `push_subscription`

| Kolom | Tipe | Constraint | Keterangan |
|---|---|---|---|
| `id` | `uuid` | PK (`@default(uuid())`) | |
| `household_id` | `uuid` | FK -> `household.id` (RESTRICT) | Tenant scope |
| `user_id` | `uuid` | FK -> `user.id` (RESTRICT) | Pemilik perangkat |
| `endpoint` | `text` | UNIQUE, NOT NULL | Push service endpoint browser |
| `p256dh` | `varchar(255)` | NOT NULL | Public encryption key browser |
| `auth` | `varchar(255)` | NOT NULL | Auth secret browser |
| `user_agent` | `varchar(255)` | Nullable | Label perangkat (mis. Chrome Android / Safari iOS) |
| `notify_gmail_auto_saved` | `boolean` | NOT NULL, default `true` | Preferensi notifikasi |
| `notify_gmail_needs_review` | `boolean` | NOT NULL, default `true` | Preferensi notifikasi |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `last_used_at` | `timestamptz` | Nullable | Terakhir berhasil dikirim push |
| `revoked_at` | `timestamptz` | Nullable | Diisi saat unsubscribe / logout / HTTP 404-410 |

- Index:
  - `@@index([householdId, userId, revokedAt])` — lookup perangkat aktif user.

---

## 3. Interface & Contract

### Provider Seams (`lib/server/providers/`)
- `lib/server/crypto.ts`: `encryptSecret(plaintext: string): string`, `decryptSecret(payload: string): string` (AES-256-GCM).
- `lib/server/providers/web-push.ts` (`WebPushProvider`):
  - `send(subscription, payload: PushPayload): Promise<{ ok: true } | { ok: false; gone: boolean; statusCode?: number }>`
- `lib/server/providers/gmail.ts` (`GmailApiProvider`):
  - `buildAuthUrl(state: string): string`
  - `exchangeCode(code: string): Promise<GmailTokens & { email: string }>`
  - `refreshAccessToken(refreshToken: string): Promise<GmailTokens>`
  - `revokeToken(token: string): Promise<void>`
  - `watchInbox(accessToken: string, topicName: string): Promise<{ historyId: string; expiration: Date }>`
  - `stopWatch(accessToken: string): Promise<void>`
  - `listHistoryMessages(accessToken: string, startHistoryId: string): Promise<{ messageIds: string[]; latestHistoryId: string }>`
  - `listRecentMessages(accessToken: string, query: string, maxResults: number): Promise<string[]>`
  - `getMessage(accessToken: string, messageId: string): Promise<GmailRawMessage>`
  - `getAttachment(accessToken: string, messageId: string, attachmentId: string): Promise<Uint8Array>`
- `lib/server/providers/gmail-parser.ts` (`GmailSlipParserProvider`):
  - `parse(input: { sender: string; subject: string; receivedAt: Date; plainText: string; pdfText?: string; imageAttachment?: { bytes: Uint8Array; mimeType: string } }): Promise<GmailParseExtraction>`
  - Reuse `resolveModelChain` (`ADR-003`) + Zod fail-closed.

### Email Pre-filter & Smart Wallet Routing (`lib/server/gmail/`)
- `lib/server/gmail/email-filter.ts`:
  - `evaluateSlipCandidate(headers: { sender: string; subject: string; snippet: string }): { isCandidate: boolean; reason: string; senderDomain: string | null; guessedInstitutionKey: string | null }`
  - Blacklist tegas: OTP, kode verifikasi, reset password, login alert, newsletter/unsubscribe promo.
  - Whitelist/heuristik bank & e-wallet Indonesia: BCA, Mandiri/Livin', BRI/BRImo, BNI, BSI, Bank Jago, SeaBank, Jenius/BTPN, Permata, CIMB, Danamon, GoPay/Gojek, OVO, DANA, ShopeePay/Shopee, Grab, Tokopedia, QRIS, plus kata kunci transaksi (`bukti transfer`, `transaksi berhasil`, `pembayaran berhasil`, `e-receipt`, `invoice`, `debit`, `kredit`).
- `lib/server/gmail/wallet-routing.ts`:
  - `resolveTargetWallet({ rules, activeWallets, institutionKey, senderDomain, accountLast4, fallbackWalletId, useFallbackWallet })`
  - Prioritas:
    1. Rule eksplisit cocok `(institutionKey + accountLast4)` -> `RULE_EXACT`.
    2. Rule eksplisit cocok `(institutionKey)` atau `(senderDomain)` tanpa `accountLast4` -> `RULE_INSTITUTION`.
    3. Auto-match ke `activeWallets` (cocokkan `institutionKey` terhadap `officialInstitution.normalizedName`, `customInstitution.normalizedName`, atau normalisasi `wallet.name`):
       - Tepat 1 dompet cocok -> `AUTO_MATCH_UNIQUE`.
       - `>1` dompet cocok -> `AMBIGUOUS_MULTIPLE_WALLETS` (kembalikan `candidateWalletIds` untuk saran cepat di UI, **jangan auto-save**).
    4. Jika 0 dompet cocok -> `FALLBACK` (jika `useFallbackWallet && fallbackWalletId` aktif) atau `UNMATCHED` (`NEEDS_REVIEW`).

### Repository Interfaces (`lib/server/repositories/`)
Semua method route user **wajib menerima `(householdId, userId)`**:
- `NotificationRepository`:
  - `listActiveByUser(householdId, userId)`
  - `upsertSubscription(householdId, userId, data)`
  - `updatePreferences(householdId, userId, prefs)`
  - `revokeByEndpoint(householdId, userId, endpoint)` / `revokeById(id)` (internal untuk HTTP 404/410)
  - `touchLastUsed(id)`
- `GmailRepository`:
  - `listConnectionsByUser(householdId, userId)` & `findConnectionById(householdId, userId, connectionId)`
  - `findActiveConnectionByHouseholdEmail(householdId, gmailEmail)` (cek duplikat email dalam 1 household)
  - `findActiveConnectionsByEmail(gmailEmail)` (khusus webhook Pub/Sub; tetap cek membership `APPROVED`!)
  - `listExpiringWatches(beforeDate)` (khusus cron renewal)
  - `upsertConnection(householdId, userId, data)` / `updateConnection(id, data)`
  - `listWalletRulesByUser(householdId, userId)` / `upsertWalletRule(householdId, userId, data)` / `deleteWalletRule(householdId, userId, ruleId)`
  - `findSyncItemByMessageId(connectionId, gmailMessageId)`
  - `createSyncItem(data)`
  - `listSyncItemsByUser(householdId, userId, filter)`
  - `findSyncItemById(householdId, userId, itemId)`
  - `updateSyncItem(householdId, userId, itemId, data)`
  - `purgeOldSyncItems(beforeDate)`

### Service Interfaces (`lib/server/services/`)
- `NotificationService`:
  - `subscribe(actor, input)`
  - `unsubscribe(actor, endpoint)`
  - `updatePreferences(actor, prefs)`
  - `sendTest(actor)`
  - `notifyGmailAutoSaved(actor, txSummary)`
  - `notifyGmailNeedsReview(actor, itemSummary)`
  - `notifyGmailReauthRequired(actor)`
- `GmailIntegrationService`:
  - `createConnectUrl(actor)` (generate signed OAuth `state` via `jose`)
  - `handleOAuthCallback(actor, code, state)` (tukar token, enkripsi, simpan, panggil `watchInbox`)
  - `getStatus(actor)` (tanpa token; mengembalikan status, email, `defaultWalletId`, `autoSaveEnabled`, `pendingReviewCount`, `lastSyncedAt`)
  - `updateSettings(actor, input)` (validasi kepemilikan/akses `defaultWalletId`)
  - `disconnect(actor)` (panggil `stopWatch` + `revokeToken`, ubah status `DISCONNECTED`, hapus token terenkripsi)
- `GmailSyncService`:
  - `syncFromWebhook(emailAddress, incomingHistoryId)` (verifikasi membership user masih `APPROVED`, proses delta `history.list`, maks 10 pesan per invoke agar aman dalam `maxDuration = 30`)
  - `syncManual(actor)` (tarik maks 10 email kandidat 24 jam terakhir)
  - `confirmItem(actor, itemId, overrideInput, idempotencyKey?)` (buat `Transaction` via `TransactionService` dengan `source = GMAIL` + update status item `CONFIRMED`)
  - `skipItem(actor, itemId)`
  - `runDailyMaintenance()` (renew watch < 48 jam + catch-up sync + purge item > 90 hari)

### HTTP Contract (`app/api/`)

| Route | Method | Auth | Request | Response |
|---|---|---|---|---|
| `/api/notifications/vapid-public-key` | `GET` | Session `APPROVED` | - | `{ publicKey, enabled }` |
| `/api/notifications/subscriptions` | `GET` | Session `APPROVED` | - | `{ subscriptions[], preferences }` |
| `/api/notifications/subscriptions` | `POST` | Session `APPROVED` | `{ endpoint, keys: { p256dh, auth }, userAgent? }` | `201 { subscription }` |
| `/api/notifications/subscriptions` | `PATCH` | Session `APPROVED` | `{ notifyGmailAutoSaved?, notifyGmailNeedsReview? }` | `200 { preferences }` |
| `/api/notifications/subscriptions` | `DELETE` | Session `APPROVED` | `{ endpoint }` | `200 { revoked: true }` |
| `/api/notifications/test` | `POST` | Session `APPROVED` | - | `200 { sentCount, failedCount }` |
| `/api/integrations/gmail/connect` | `GET` | Session `APPROVED` | - | `302` redirect ke Google OAuth |
| `/api/integrations/gmail/callback` | `GET` | Session `APPROVED` + signed `state` | `?code=...&state=...` | `302` redirect `/profile?gmail=connected` / `error` |
| `/api/integrations/gmail` | `GET` | Session `APPROVED` | - | `200 { connections[], walletRules[], pendingReviewCount }` |
| `/api/integrations/gmail/connections/[id]` | `PATCH` | Session `APPROVED` | `{ fallbackWalletId?, useFallbackWallet?, autoSaveEnabled?, status?: ACTIVE \| PAUSED }` | `200 { connection }` |
| `/api/integrations/gmail/connections/[id]` | `DELETE` | Session `APPROVED` | - | `200 { disconnected: true }` |
| `/api/integrations/gmail/wallet-rules` | `GET` / `POST` | Session `APPROVED` | `{ institutionKey, senderDomain?, accountLast4?, targetWalletId }` | `200/201 { rule }` |
| `/api/integrations/gmail/wallet-rules/[id]` | `DELETE` | Session `APPROVED` | - | `200 { deleted: true }` |
| `/api/integrations/gmail/sync` | `POST` | Session `APPROVED` | `{ connectionId? }` | `200 { processed, autoSaved, needsReview, skipped, failed }` |
| `/api/integrations/gmail/items` | `GET` | Session `APPROVED` | `?status=NEEDS_REVIEW&limit=20` | `200 { items[] }` |
| `/api/integrations/gmail/items/[id]/confirm` | `POST` | Session `APPROVED` + `Idempotency-Key` | `{ type: MONEY_IN \| MONEY_OUT, amountMinor, category, occurredAt, merchant?, note?, walletId, rememberWalletRule? }` **atau** `{ type: TRANSFER, amountMinor, occurredAt, merchant?, note?, fromWalletId, toWalletId }` | `201 { transaction, transactions?, item, createdRule? }` |
| `/api/integrations/gmail/items/[id]/skip` | `POST` | Session `APPROVED` | - | `200 { item }` |
| `/api/webhooks/gmail` | `POST` | **Pub/Sub OIDC JWT** (bypass cookie di `proxy.ts`) | Pub/Sub push JSON `{ message: { data } }` | `200 { ok: true }` |
| `/api/cron/gmail-maintenance` | `GET` | **Bearer `CRON_SECRET`** (bypass cookie di `proxy.ts`) | - | `200 { renewed, synced, purged }` |

### Validasi Rules Utama (Zod)
- `fallbackWalletId` / `targetWalletId`: UUID valid, wajib aktif (`archivedAt IS NULL`) dan dapat diakses user (`PERSONAL` milik sendiri atau `SHARING` dalam household).
- `accountLast4`: opsional, regex `/^\d{4}$/` (dilarang menerima nomor rekening/kartu penuh).
- `confirmGmailItemSchema` (discriminated by `type`):
  - `MONEY_IN | MONEY_OUT`: `walletId` (UUID aktif & dapat diakses), `category` cocok dengan `type`, `amountMinor` positif `<= 2_147_483_647` maks 2 desimal, `occurredAt` `YYYY-MM-DD` tidak di masa depan, opsional `rememberWalletRule`.
  - `TRANSFER`: `fromWalletId` & `toWalletId` (keduanya UUID aktif & dapat diakses, `fromWalletId !== toWalletId`), `amountMinor` & `occurredAt` sama; tanpa `category` wajib dan tanpa `rememberWalletRule` (membuat 2 leg `TRANSFER` via `TransactionService.createFromGmail` dengan `transfer_group_id` sama; `gmail_sync_item.transaction_id` menaut ke leg keluar utama). Di UI `GmailConfirmSheet`, arah pre-fill mengikuti hasil ekstraksi slip: slip debit (`MONEY_OUT`) mengisi `fromWalletId` sehingga user memilih `toWalletId`; slip kredit (`MONEY_IN`) mengisi `toWalletId` sehingga user memilih `fromWalletId` (keduanya tetap dapat diubah).
- `extractedJson`:
  - `isFinancialSlip`: boolean
  - `type`: `MONEY_IN | MONEY_OUT` (jika transfer / ambigu -> `NEEDS_REVIEW`)
  - `amountMinor`: number positif `<= 2_147_483_647`, maks 2 desimal
  - `currencyCode`: ISO 4217 3 huruf (hanya `IDR` yang boleh auto-save)
  - `occurredAt`: `YYYY-MM-DD`, tidak boleh di masa depan (`isFutureDateOnly` zona `Asia/Jakarta`)
  - `category`: salah satu `CATEGORIES` yang cocok dengan `type`
  - `sourceInstitution`: string opsional (dinormalisasi ke `institutionKey`)
  - `accountLast4`: string opsional 4 digit
  - `confidence`: `0..1`

---

## 4. Async, Webhook & Cron (`vercel.json`)

- **Real-time**: Google Cloud Pub/Sub Push ke `POST /api/webhooks/gmail` (`export const maxDuration = 30`).
- **Scheduled**: `vercel.json` -> `crons: [{ path: "/api/cron/gmail-maintenance", schedule: "0 2 * * *" }]` (1x/hari, sesuai batas Vercel Hobby).
- **Update `proxy.ts`**: Tambahkan `/api/webhooks/gmail` dan `/api/cron/gmail-maintenance` ke daftar pengecualian cookie gate (`PUBLIC_API_ROUTES`), dengan autentikasi kriptografis ketat di dalam masing-masing route handler.

---

## 5. Test Scenario (BDD)

### Unit Tests (Vitest)
- `crypto.test.ts`: encrypt/decrypt round-trip AES-256-GCM, reject tampered ciphertext/tag.
- `email-filter.test.ts`: loloskan email slip BCA/Mandiri/BRI/GoPay/OVO/QRIS; tolak OTP, login alert, promo/newsletter.
- `gmail-parser.test.ts`: validasi Zod fail-closed pada output Gemini invalid, fallback model chain pada 429/503, tolak tanggal masa depan.
- `wallet-routing.test.ts`:
  - prioritas `RULE_EXACT (bank + accountLast4)` mengalahkan `RULE_INSTITUTION (bank saja)` dan auto-match.
  - auto-match berhasil jika tepat 1 dompet cocok via `officialInstitution` / `customInstitution` / nama dompet.
  - mengembalikan `AMBIGUOUS_MULTIPLE_WALLETS` jika ada >1 dompet dengan bank yang sama tanpa rule `accountLast4`.
  - fallback ke `UNMATCHED` (`NEEDS_REVIEW`) jika tidak ada dompet cocok dan `useFallbackWallet = false`.
- `gmail-sync.test.ts`:
  - auto-save hanya saat `autoSaveEnabled && resolvedWallet aktif && confidence >= 0.85 && IDR && non-duplikat`.
  - turunkan ke `NEEDS_REVIEW` saat routing ambigu/unmatched, confidence rendah, mata uang non-IDR, dompet terarsip, atau potensi duplikat (termasuk duplikat lintas-user pada dompet `SHARING`).
  - idempoten untuk `gmailMessageId` yang sama.
  - status `REAUTH_REQUIRED` saat refresh token gagal `invalid_grant` + kirim notifikasi re-auth tepat 1 kali.
- `notifications.test.ts`: kirim ke multi-device, auto-revoke subscription pada HTTP `404`/`410`, hormati preferensi toggle.

### Integration & Route Tests
- `notifications-routes.test.ts`: subscribe, update prefs, test push, unsubscribe; user B tidak bisa mencabut/melihat subscription user A.
- `gmail-routes.test.ts`:
  - isolasi privasi ketat: Owner household tidak bisa GET status/items Gmail milik Member (404/isolated).
  - user `REVOKED` tidak diproses saat webhook masuk.
  - webhook menolak request tanpa OIDC JWT valid (401).
  - cron menolak request tanpa `CRON_SECRET` valid (401).
  - confirm item membuat transaksi `source = GMAIL` + idempotency replay bekerja.

### E2E / Device QA
- Alur `/profile`: aktifkan notifikasi PWA, uji notifikasi masuk, hubungkan Gmail, atur dompet default & toggle auto-save.
- Alur `/transactions`: banner slip `NEEDS_REVIEW` muncul -> buka sheet review -> simpan -> transaksi muncul dengan badge `Gmail`.
- Uji klik notifikasi di HP Android Chrome & iOS Home Screen PWA (cold start & warm start).

---

## 6. Task Breakdown

### Fase 1 — PWA & Web Push Notifications
- [x] Install `web-push` dan `@types/web-push` via `bun add`
- [x] Tambah model `PushSubscription` di `prisma/schema.prisma` + buat migrasi SQL
- [x] Buat `public/sw.js` + header `Cache-Control: no-cache` di `next.config.ts`
- [x] Buat `lib/server/providers/web-push.ts`, `repositories/notifications.ts`, `services/notifications.ts`, `contracts/notifications.ts`
- [x] Buat API Routes `/api/notifications/*` + unit & route tests
- [x] Buat UI pengaturan **Notifikasi HP** di `/profile` (termasuk deteksi & panduan iOS Home Screen)

### Fase 2 — Gmail OAuth & Token Vault
- [x] Tambah `TransactionSource.GMAIL`, `GmailConnection`, `GmailSyncItem` di `prisma/schema.prisma` + migrasi SQL
- [x] Buat `lib/server/crypto.ts` (AES-256-GCM) + unit test
- [x] Buat `lib/server/providers/gmail.ts` + `repositories/gmail.ts` + `services/gmail-integration.ts`
- [x] Buat API Routes `/api/integrations/gmail/connect`, `callback`, dan `/api/integrations/gmail` (`GET/PATCH/DELETE`)
- [x] Update `.env.example` dengan daftar variabel baru

### Fase 3 — Email Filter, Gemini Slip Parser & Sync Engine
- [x] Buat `lib/server/gmail/email-filter.ts` + unit tests (bank/e-wallet Indonesia vs OTP/promo)
- [x] Buat `lib/server/providers/gmail-parser.ts` (HTML-to-text, `unpdf` untuk PDF, Gemini structured output + Zod)
- [x] Buat `lib/server/services/gmail-sync.ts` (dedup `gmailMessageId` + `computeRowFingerprint`, auto-save vs `NEEDS_REVIEW`, trigger `NotificationService`)
- [x] Buat API Routes `/api/integrations/gmail/sync`, `/items`, `/items/[id]/confirm`, `/items/[id]/skip`
- [x] Update `lib/server/contracts/transactions.ts` & UI transaksi untuk mendukung badge sumber `GMAIL`

### Fase 4 — Real-time Webhook & Daily Cron
- [x] Update `proxy.ts` untuk mengecualikan `/api/webhooks/gmail` & `/api/cron/gmail-maintenance` dari cookie gate
- [x] Buat `POST /api/webhooks/gmail` dengan verifikasi Google OIDC JWT
- [x] Buat `GET /api/cron/gmail-maintenance` dengan verifikasi `CRON_SECRET` + tambah `vercel.json`
- [x] Tulis route & integration tests untuk webhook, cron, dan isolasi privasi

### Fase 5 — UI Integrasi Gmail & Inbox Review
- [x] Terapkan **Antislop Mode 1 (During)** (`antislop`, `antislop-ui`, `antislop-copywriting`, `antislop-human`, `antislop-layoutmobile`) selama pengerjaan UI, bukan hanya di akhir.
- [x] Tambah seksi **Otomatisasi & Notifikasi** di `/profile` (`ProfileSection` + `SettingsRow` + `ProfileSheet` per tugas: Notifikasi HP, Sinkronisasi Gmail, Aturan Dompet)
- [x] Tambah banner & sheet **Slip Gmail Perlu Konfirmasi** di `/transactions` (`ActivityView`)
- [x] Dukungan deep-link URL `?highlight=<txId>` dan `?gmailItem=<itemId>` saat user tap notifikasi HP
- [x] Audit Antislop Delivery Gate (tujuan setiap elemen jelas, tanpa em-dash `—`, tanpa CTA/copy generik, WCAG AA 4.5:1 / 3:1, mobile 390px tanpa overflow, tap target ≥ 44px, semua state empty/loading/error ada, keyboard navigation).

### Fase 6 — Verifikasi Akhir & Follow-up UAT
- [x] Jalankan `bun run test`, `bun run lint`, dan `bun run build`
- [x] Review & UAT E2E lokal dengan PostgreSQL lokal + Mock Gmail/Push Simulator (9/9 PASS)
- [x] Dukungan `TRANSFER` pada konfirmasi manual slip Gmail (`confirmGmailItemSchema`, `TransactionService.createFromGmail`, `GmailSyncService.confirmItem`, `GmailConfirmSheet.tsx`, + unit & integration tests)
- [x] Component hygiene & cleanup: ganti `<select>` mentah dompet cadangan di `GmailSyncSheet.tsx` dengan `components/ui/Select.tsx`, ekstrak `FeedbackBox` ke `components/ui/`, promosikan `ProfileSheet` ke `components/ui/Sheet.tsx` agar tidak cross-domain import di `GmailConfirmSheet.tsx`, dan bersihkan file temp untracked (`.phase2-baseline-review.mjs`, `.tmp-shot.mjs`)
- [ ] Uji end-to-end di perangkat HP (Android Chrome & iOS Home Screen PWA) — menunggu perangkat fisik + kredensial Google Cloud/VAPID nyata
- [x] Update Progress Log & Keputusan Teknis di dokumen ini

---

## 7. Progress Log

| Tanggal | Task selesai | Catatan / deviasi dari plan |
|---|---|---|
| 2026-12-15 | Revisi dokumen (Multi-Gmail, Smart Wallet Routing 3-Lapis, Anti-Duplikat Household) | Diperbarui sesuai diskusi produk: maks 3 Gmail/user, partial unique `UNIQUE(household_id, gmail_email)` aktif, tabel `gmail_wallet_rule` + `accountLast4` auto-learning, deteksi duplikat lintas-user pada dompet `SHARING`. |
| 2026-12-16 | Fase 1-5 selesai: PWA Web Push, Gmail OAuth/token vault, parser & sync engine, webhook/cron, UI profil + review slip + deep-link | Schema/migrasi, seluruh API route, service, provider, unit/route test (74 file, 739 test), lint, dan production build lulus. UI memakai `ProfileSheet`/`ProfileSection` existing dan mockup `docs/design/gmail-pwa-mockup.html`. |
| 2026-12-16 | Verifikasi akhir otomatis selesai; QA perangkat fisik belum | `bun run test` 739/739 lulus, `bun run lint` lulus (warning hanya file lama di `docs/qa/harness`), `bun run build` sukses. Uji push nyata Android Chrome/iOS Home Screen + OAuth/PubSub nyata menunggu kredensial & perangkat. |
| 2026-12-16 | Security review OTP & hardening | Lihat `docs/qa/security-gmail-otp-2026-12-16.md`: filter OTP kini mencakup body email + pola TAC/mPIN/PIN, metadata email terfilter diredaksi, `notes` model tidak disimpan, auto-save hanya domain bank/e-wallet terpercaya, scope OAuth diverifikasi read-only, endpoint Web Push dibatasi allowlist HTTPS. Test naik menjadi 749/749 lulus, lint dan build tetap sukses. |
| 2026-12-16 | Review kode, perbaikan visual/concurrency, & UAT E2E lokal | Perbaikan diterapkan (`components/ui/Switch.tsx` fix `left-0`, idempotency deterministik `gmail-confirm:<itemId>`, preservasi fallback saat reconnect, dedup untuk non-auto-save, filter OTP `pdfText`, hapus CLS skeleton `GmailReviewFlow`, origin guard `sw.js`, dan `gmail.integration.test.ts` di DB lokal). Unit test 753/753 PASS, integration test 41/41 PASS, E2E lokal 9/9 PASS. |
| 2026-12-16 | Update Spec & Dev Plan untuk dukungan konfirmasi manual `TRANSFER` + component hygiene | Hasil UAT mencatat kebutuhan mengonfirmasi slip pindah saldo/top-up antar dompet sendiri sebagai `TRANSFER` (`fromWalletId` + `toWalletId`, 2 leg net-zero). Spec AC-F9-9 & kontrak Dev Plan diperbarui lebih dulu (DDD) sebelum implementasi oleh OpenCode. |
| 2026-12-16 | Perbaikan hasil review kode & DB lokal | `Switch` diekstrak ke `components/ui/Switch.tsx` dengan thumb `left-0`; `confirmItem` memakai idempotency key deterministik `gmail-confirm:<itemId>`; reconnect Gmail mempertahankan dompet cadangan; deteksi duplikat juga berjalan pada mode selalu konfirmasi; teks PDF dicek blacklist OTP; attachment gambar dibatasi JPEG/PNG/WebP minimal 8 KB; origin service worker divalidasi; cleanup fixture integration mencakup tabel Gmail/Push; ditambah integration test Gmail DB lokal. Verifikasi: 753 unit/route test, 41 integration test (10 file) lulus di PostgreSQL lokal, lint 0 error, build sukses. |
| 2026-12-16 | Follow-up Fase 6: konfirmasi manual `TRANSFER` + component hygiene | `confirmGmailItemSchema` memakai discriminated union `MONEY_IN/MONEY_OUT/TRANSFER`; `createFromGmail` membuat 2 leg `source = GMAIL` dengan `transfer_group_id` sama; sheet konfirmasi punya mode Transfer dengan pre-fill arah sesuai slip (debit mengisi dompet asal, kredit mengisi dompet tujuan) dan quick-pick sesuai arah; `Sheet`, `FeedbackBox`, `Switch` dipromosikan ke `components/ui/`; fallback wallet memakai `Select`; file temp root dibersihkan. Unit & integration test Transfer ditambahkan. |

---

## 8. Keputusan Teknis

| Tanggal | Keputusan | Alasan | Update Spec/ADR? |
|---|---|---|---|
| 2026-12-15 | Gmail REST API langsung via `fetch` (tanpa SDK `googleapis`) | Menjaga bundle serverless Vercel ringan dan cold start cepat | ADR-009 |
| 2026-12-15 | Pub/Sub Push + 1 Daily Cron renewal (bukan polling 5 menit) | Vercel Hobby membatasi cron 1x/hari; Pub/Sub memberi real-time gratis | ADR-009 |
| 2026-12-15 | Web Push VAPID standar + SW minimal `public/sw.js` | Nol biaya, tanpa vendor lock-in, tidak mengganggu sliding session auth | ADR-010 |
| 2026-12-15 | Hybrid Auto-Save (`confidence >= 0.85`) + `NEEDS_REVIEW` | Menyeimbangkan otomatisasi penuh dengan keamanan akurasi saldo | Spec F9 |
| 2026-12-15 | Multi-Gmail (maks 3/user) + `UNIQUE(household_id, gmail_email)` saat aktif | Mendukung banyak akun Gmail pribadi sambil mencegah duplikasi email sama oleh 2 anggota keluarga | Spec F9, ADR-009 |
| 2026-12-15 | Smart Wallet Routing 3-Lapis (`gmail_wallet_rule` + auto-match metadata bank + `accountLast4`) | 1 Gmail menerima banyak bank; memanfaatkan katalog `BankInstitution` & `UserCustomInstitution` existing tanpa menebak bila ambigu | Spec F9, Dev Plan |
| 2026-12-16 | Dedup pesan per `(connectionId, gmailMessageId)` + idempotency key `gmail-auto:<connectionId>:<messageId>` saat auto-save | Webhook Pub/Sub bersifat at-least-once; kombinasi unique item + idempotency transaksi mencegah pencatatan ganda saat retry/race. | Dev Plan §2, AC-F9-7 |
| 2026-12-16 | Preferensi notifikasi disimpan per subscription aktif user; GET subscription mengembalikan `endpoint` milik user sendiri untuk mencocokkan perangkat aktif di sheet | Menghindari status "aktif di HP ini" palsu setelah logout/login di perangkat yang sama; endpoint hanya milik sesi terautentikasi. | Dev Plan §3, AC-F9-1/8 |
| 2026-12-16 | `web-push` diimpor sebagai named export (`sendNotification`, `setVapidDetails`) | Turbopack tidak menemukan default export CJS `web-push`; named export lolos production build. | ADR-010 |
| 2026-12-16 | Konfirmasi manual `TRANSFER` di sheet konfirmasi Gmail (auto-save tetap hanya `MONEY_IN \| MONEY_OUT`) | Mencegah pindah saldo / top-up antar dompet sendiri tercatat sebagai pengeluaran/pemasukan ganda di laporan; tetap aman karena user wajib memilih dompet asal & tujuan secara eksplisit tanpa auto-rule. | Spec F9 (AC-F9-9), Dev Plan |
