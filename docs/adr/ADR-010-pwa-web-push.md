# ADR-010: Notifikasi HP PWA Menggunakan Standar Web Push (VAPID) + Service Worker Minimal

**Status:** Proposed
**Tanggal:** 2026-12-15 · **Engineer:** Developer

## Konteks

Pengguna perlu menerima notifikasi langsung di HP saat email slip transaksi dicatat otomatis atau membutuhkan konfirmasi, tanpa harus membangun aplikasi mobile native dan tanpa biaya layanan push berbayar. Financial Diary sudah memiliki `app/manifest.ts` dan metadata `appleWebApp`, tetapi belum memiliki Service Worker maupun mekanisme push notification.

## Keputusan

Gunakan **standar Web Push API dengan VAPID** melalui library `web-push` di server Node.js, dipasangkan dengan **Service Worker minimal (`public/sw.js`)** yang hanya menangani event `push` dan `notificationclick` (tanpa agresif caching HTML/API Next.js App Router).

## Alasan & Alternatif

- **Dipilih karena:**
  - 100% gratis tanpa kuota vendor (menggunakan push service bawaan browser: FCM untuk Chrome/Android, APNs Web Push untuk Safari/iOS, Mozilla Push untuk Firefox).
  - Tidak ada vendor lock-in dan tidak ada data transaksi yang dikirim ke pihak ketiga analitik/CRM.
  - Service Worker minimal menghindari bug klasik PWA seperti cache halaman auth basi atau konflik dengan sliding session cookie (ADR-002).
- **Alternatif A — Firebase Cloud Messaging (FCM SDK) / OneSignal (tidak dipilih):** Menambah konfigurasi/SDK client besar, kompleksitas tambahan, dan mengirim payload notifikasi lewat vendor perantara yang tidak diperlukan.
- **Alternatif B — Full offline-first Service Worker dengan Workbox (tidak dipilih):** Di luar scope fitur; berisiko mengganggu revalidasi session per-request dan data ledger real-time.

## Trade-off

- **Positif:** Nol biaya, standar terbuka W3C, privasi terjaga (payload terenkripsi end-to-end antara server dan browser), implementasi SW ringkas dan mudah diaudit.
- **Negatif:**
  - Di **iOS/iPadOS (16.4+)**, Web Push hanya tersedia setelah pengguna memasang PWA via *Add to Home Screen* dan membuka app dalam mode standalone.
  - Endpoint push dapat kedaluwarsa (`404`/`410 Gone`) bila user membersihkan data browser atau uninstall PWA; server wajib melakukan pembersihan otomatis.

## Detail Implementasi (kontrak)

- **VAPID Keys:**
  - `NEXT_PUBLIC_VAPID_PUBLIC_KEY`: aman dikirim ke browser untuk `pushManager.subscribe({ applicationServerKey })`.
  - `VAPID_PRIVATE_KEY` & `VAPID_SUBJECT` (`mailto:...`): server-only, tidak pernah diekspos ke client.
- **Service Worker (`public/sw.js`):**
  - Didaftarkan dari client component saat browser mendukung `serviceWorker` dan `PushManager`.
  - Header respons untuk `/sw.js` (via `next.config.ts`): `Cache-Control: no-cache, no-store, must-revalidate` dan `Content-Type: application/javascript; charset=utf-8` agar update SW selalu cepat terdeteksi.
  - Event `push`: parse JSON `{ title, body, url, tag, icon }`, tampilkan notifikasi via `self.registration.showNotification(...)`.
  - Event `notificationclick`: tutup notifikasi, fokuskan tab PWA yang sudah terbuka jika origin sama lalu navigasi ke `url`, atau buka window baru ke `url`.
- **Manajemen Subscription (`push_subscription`):**
  - Multi-perangkat per user (`UNIQUE(endpoint)`).
  - Saat pengiriman gagal dengan status `404` atau `410`, server otomatis menandai `revoked_at = now()`.
  - Saat user logout atau menghapus perangkat dari `/profile`, subscription perangkat terkait dicabut (`revoked_at = now()`).
- **Privasi Payload Lock Screen:**
  - Isi notifikasi dibatasi pada informasi ringkas (mis. nominal & nama merchant, atau jumlah slip yang perlu dicek), tidak pernah menyertakan total saldo rekening atau isi email mentah.

## Referensi

- `docs/spec/feat-gmail-auto-sync.md` — AC-F9-1, AC-F9-2, AC-F9-8
- `docs/adr/ADR-002-auth-jwt-session.md` — Sliding session cookie
- `docs/adr/ADR-007-free-tier-deployment.md` — Zero-cost stack
