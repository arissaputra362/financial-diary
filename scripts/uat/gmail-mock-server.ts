/**
 * Local UAT Mock Gmail + Google OAuth + Push Notification Simulator (ala Mailpit).
 * Runs on http://localhost:4099 (override with GMAIL_MOCK_PORT).
 * Dev/UAT only — never used in production.
 */

import { randomUUID } from "node:crypto";

const PORT = Number(process.env.GMAIL_MOCK_PORT || 4099);
const APP_BASE = process.env.APP_BASE_URL || "http://localhost:3000";

type MockEmail = {
  id: string;
  threadId: string;
  mailbox: string;
  from: string;
  subject: string;
  snippet: string;
  bodyText: string;
  internalDateMs: number;
  historyId: number;
};

type MockPushNotification = {
  id: string;
  title: string;
  body: string;
  url: string;
  tag: string;
  deviceCount: number;
  sentAt: string;
};

const DEFAULT_ACCOUNTS = [
  "aris.pribadi@gmail.com",
  "aris.kantor@gmail.com",
  "aris.belanja@gmail.com",
  "keluarga@gmail.com",
];

let historyCounter = 1000;
const messages: MockEmail[] = [];
const pushLog: MockPushNotification[] = [];
const authCodes = new Map<string, { email: string }>();
const accessTokens = new Map<string, { email: string }>();
const refreshTokens = new Map<string, { email: string }>();
const invalidGrantAccounts = new Set<string>();

function toBase64Url(input: string): string {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function addEmail(input: {
  mailbox: string;
  from: string;
  subject: string;
  bodyText: string;
  snippet?: string;
}): MockEmail {
  historyCounter += 1;
  const email: MockEmail = {
    id: `mock-msg-${randomUUID().slice(0, 8)}`,
    threadId: `mock-thr-${randomUUID().slice(0, 8)}`,
    mailbox: input.mailbox.trim().toLowerCase(),
    from: input.from,
    subject: input.subject,
    snippet: (input.snippet ?? input.bodyText).slice(0, 180),
    bodyText: input.bodyText,
    internalDateMs: Date.now(),
    historyId: historyCounter,
  };
  messages.unshift(email);
  return email;
}

function todayJakarta(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function presetPayload(preset: string, mailbox: string) {
  const date = todayJakarta();
  switch (preset) {
    case "jago_autosave":
      return {
        mailbox,
        from: "Bank Jago <notifikasi@bankjago.com>",
        subject: "Transaksi Berhasil Rp50.000 di Kopi Kenangan",
        bodyText: `Pembayaran QRIS berhasil.\nBank: Bank Jago\nNominal: Rp50.000\nMerchant: Kopi Kenangan\nTanggal: ${date}\nTipe: Pembayaran / Debit`,
      };
    case "bca_ambiguous":
      return {
        mailbox,
        from: "BCA <bca@bca.co.id>",
        subject: "Bukti Transaksi BCA Rp250.000",
        bodyText: `Transaksi berhasil dari rekening BCA *8821.\nNominal: Rp250.000\nMerchant: Tokopedia QRIS\nTanggal: ${date}\nJenis: Uang keluar / Pembayaran`,
      };
    case "bca_duplicate":
      return {
        mailbox,
        from: "BCA <bca@bca.co.id>",
        subject: "Notifikasi Transaksi BCA Rp125.000",
        bodyText: `Pembayaran berhasil dari rekening BCA.\nNominal: Rp125.000\nMerchant: Superindo\nTanggal: ${date}\nJenis: Uang keluar`,
      };
    case "usd_foreign":
      return {
        mailbox,
        from: "BCA <bca@bca.co.id>",
        subject: "E-Receipt Pembayaran Kartu USD 12.50",
        bodyText: `Pembayaran berhasil di Spotify.\nNominal: USD 12.50\nTanggal: ${date}\nKartu BCA *8821`,
      };
    case "otp_blocked":
      return {
        mailbox,
        from: "BCA <security@bca.co.id>",
        subject: "Kode OTP Transaksi Anda",
        bodyText:
          "Kode OTP Anda adalah 482910. Jangan berikan kode OTP ini kepada siapa pun termasuk pihak bank.",
      };
    case "promo_blocked":
      return {
        mailbox,
        from: "BCA Promo <promo@bca.co.id>",
        subject: "Promo Spesial Diskon Hingga 50% Akhir Tahun",
        bodyText:
          "Nikmati penawaran khusus dan flash sale khusus nasabah. Klik berhenti berlangganan jika tidak ingin menerima email.",
      };
    default:
      return null;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderOAuthPage(redirectUri: string, state: string): string {
  const buttons = DEFAULT_ACCOUNTS.map(
    (email) => `
      <form method="POST" action="/o/oauth2/v2/approve" style="margin:0;">
        <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}" />
        <input type="hidden" name="state" value="${escapeHtml(state)}" />
        <input type="hidden" name="email" value="${escapeHtml(email)}" />
        <button type="submit" class="acct-btn">
          <div>
            <div class="acct-email">${escapeHtml(email)}</div>
            <div class="acct-sub">Akun Gmail dummy lokal (read-only)</div>
          </div>
          <span class="pill">Pilih</span>
        </button>
      </form>`,
  ).join("");

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Mock Google OAuth — Financial Diary UAT</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f6f9f7; color: #17231c; margin: 0; padding: 24px 16px; display: flex; justify-content: center; }
    .card { width: 100%; max-width: 420px; background: #fff; border: 1px solid #e2eae5; border-radius: 24px; padding: 24px; box-shadow: 0 12px 30px -18px rgba(14,42,28,.25); }
    .brand { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; font-size: 14px; color: #3c4043; margin-bottom: 12px; }
    .g { width: 26px; height: 26px; border-radius: 999px; background: #1a73e8; color: #fff; display: inline-flex; align-items: center; justify-content: center; font-weight: 800; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    p { font-size: 13px; color: #46574e; margin: 0 0 14px; }
    .scope { background: #ecf8f1; border: 1px solid #b7dec8; color: #0e2a1c; border-radius: 14px; padding: 10px 12px; font-size: 12px; margin-bottom: 16px; }
    .list { display: flex; flex-direction: column; gap: 8px; }
    .acct-btn { width: 100%; min-height: 54px; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 14px; border-radius: 14px; border: 1px solid #c9d8cf; background: #fff; cursor: pointer; text-align: left; }
    .acct-btn:hover { background: #f1f5f2; border-color: #16764f; }
    .acct-email { font-size: 14px; font-weight: 700; color: #17231c; }
    .acct-sub { font-size: 11.5px; color: #46574e; margin-top: 2px; }
    .pill { background: #e3f3ea; color: #16764f; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 999px; }
    .deny { margin-top: 14px; display: inline-block; font-size: 12.5px; color: #b91c1c; text-decoration: none; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand"><span class="g">G</span> Mock Google OAuth (UAT Lokal)</div>
    <h1>Pilih akun Google</h1>
    <p>untuk dihubungkan ke Financial Diary</p>
    <div class="scope"><strong>Izin terbatas (hanya baca):</strong> <code>gmail.readonly openid email</code>. Tidak dapat mengirim atau menghapus email.</div>
    <div class="list">${buttons}</div>
    <a class="deny" href="${escapeHtml(redirectUri)}?error=access_denied&state=${encodeURIComponent(state)}">Tolak izin (uji error OAuth)</a>
  </div>
</body>
</html>`;
}

function renderMailpitUi(): string {
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>FinDiary Local Gmail & Push Simulator (ala Mailpit)</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; background: #f6f9f7; color: #17231c; margin: 0; padding: 20px; }
    .wrap { max-width: 1160px; margin: 0 auto; }
    header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 18px; }
    h1 { font-size: 20px; margin: 0; }
    .sub { font-size: 13px; color: #46574e; margin: 2px 0 0; }
    .grid { display: grid; grid-template-columns: 1.3fr 1fr; gap: 16px; }
    @media (max-width: 900px) { .grid { grid-template-columns: 1fr; } }
    .card { background: #fff; border: 1px solid #e2eae5; border-radius: 20px; padding: 16px; margin-bottom: 16px; }
    .card h2 { font-size: 15px; margin: 0 0 10px; }
    .presets { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px; }
    button, .btn { min-height: 40px; padding: 8px 12px; border-radius: 12px; border: 1px solid #c9d8cf; background: #fff; color: #17231c; font-weight: 600; font-size: 12.5px; cursor: pointer; text-align: left; text-decoration: none; display: inline-flex; align-items: center; gap: 6px; }
    button:hover, .btn:hover { background: #ecf8f1; border-color: #16764f; }
    .btn-primary { background: #16764f; color: #fff; border-color: #16764f; justify-content: center; }
    .btn-primary:hover { background: #105e3e; }
    .btn-danger { color: #b91c1c; border-color: #f3c2c2; background: #fdecec; }
    label { display: block; font-size: 12px; font-weight: 600; color: #46574e; margin-bottom: 4px; }
    input, select, textarea { width: 100%; padding: 8px 10px; border-radius: 10px; border: 1px solid #c9d8cf; font: inherit; font-size: 13px; margin-bottom: 10px; }
    .row { border-top: 1px solid #edf2ee; padding: 10px 0; }
    .row:first-child { border-top: none; }
    .meta { font-size: 11.5px; color: #46574e; }
    .title { font-size: 13.5px; font-weight: 700; }
    .push-card { background: #0e2a1c; color: #fff; border-radius: 16px; padding: 12px 14px; margin-bottom: 10px; }
    .push-card .p-body { font-size: 12.5px; color: #d6e9df; margin: 4px 0 8px; }
    .push-card a { color: #8be0b8; font-size: 12px; font-weight: 700; text-decoration: underline; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #e3f3ea; color: #16764f; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>FinDiary Local Gmail &amp; Push Simulator</h1>
        <p class="sub">Inbox dummy ala Mailpit untuk UAT OAuth Gmail, Auto-Save, Review, OTP Filter, dan Deep-Link Push.</p>
      </div>
      <div style="display:flex;gap:8px;">
        <a class="btn btn-primary" href="${escapeHtml(APP_BASE)}/profile" target="_blank">Buka /profile</a>
        <a class="btn" href="${escapeHtml(APP_BASE)}/transactions" target="_blank">Buka /transactions</a>
      </div>
    </header>

    <div class="grid">
      <div>
        <div class="card">
          <h2>1. Kirim Email Dummy (1-Klik Skenario UAT)</h2>
          <label for="mailbox">Mailbox tujuan</label>
          <select id="mailbox">
            ${DEFAULT_ACCOUNTS.map((a) => `<option value="${a}">${a}</option>`).join("")}
          </select>
          <div class="presets">
            <button onclick="sendPreset('jago_autosave')">Bank Jago Rp50.000 (Auto-Save)</button>
            <button onclick="sendPreset('bca_ambiguous')">BCA *8821 Rp250.000 (Ambigu)</button>
            <button onclick="sendPreset('bca_duplicate')">BCA Rp125.000 (Duplikat)</button>
            <button onclick="sendPreset('usd_foreign')">USD 12.50 Spotify (Non-IDR)</button>
            <button onclick="sendPreset('otp_blocked')">Email OTP 482910 (Harus SKIP)</button>
            <button onclick="sendPreset('promo_blocked')">Email Promo Diskon (Harus SKIP)</button>
          </div>
          <p id="statusMsg" class="meta" style="margin-top:10px;"></p>
        </div>

        <div class="card">
          <h2>2. Inbox Mock Gmail (<span id="msgCount">0</span>)</h2>
          <div id="inboxList" class="meta">Belum ada email dummy.</div>
        </div>
      </div>

      <div>
        <div class="card">
          <h2>3. Notifikasi Push Dummy (Layar Kunci HP)</h2>
          <div id="pushList" class="meta">Belum ada notifikasi push terkirim.</div>
        </div>

        <div class="card">
          <h2>4. Kirim Email Custom</h2>
          <label for="cFrom">From</label>
          <input id="cFrom" value="Mandiri <notifikasi@bankmandiri.co.id>" />
          <label for="cSubj">Subject</label>
          <input id="cSubj" value="Transaksi Berhasil Rp75.000" />
          <label for="cBody">Body</label>
          <textarea id="cBody" rows="3">Pembayaran QRIS berhasil sebesar Rp75.000 di Indomaret.</textarea>
          <button class="btn-primary" style="width:100%;" onclick="sendCustom()">Kirim ke Inbox</button>
        </div>
      </div>
    </div>
  </div>
  <script>
    const APP_BASE = ${JSON.stringify(APP_BASE)};
    async function refresh() {
      const res = await fetch('/api/mock/state');
      const data = await res.json();
      document.getElementById('msgCount').textContent = data.messages.length;
      const inbox = document.getElementById('inboxList');
      inbox.innerHTML = data.messages.length === 0
        ? '<p class="meta">Belum ada email dummy. Klik salah satu tombol skenario di atas.</p>'
        : data.messages.map((m) => \`
          <div class="row">
            <div class="meta"><span class="badge">\${m.mailbox}</span> · \${m.from}</div>
            <div class="title">\${m.subject}</div>
            <div class="meta">\${m.snippet}</div>
          </div>\`).join('');

      const push = document.getElementById('pushList');
      push.innerHTML = data.pushLog.length === 0
        ? '<p class="meta">Belum ada notifikasi push. Jalankan Sinkronkan di /profile.</p>'
        : data.pushLog.map((p) => \`
          <div class="push-card">
            <div style="font-size:13px;font-weight:700;">\${p.title}</div>
            <div class="p-body">\${p.body}</div>
            <a href="\${APP_BASE}\${p.url}" target="_blank">Buka Deep-Link (\${p.url})</a>
          </div>\`).join('');
    }
    async function sendPreset(preset) {
      const mailbox = document.getElementById('mailbox').value;
      const res = await fetch('/api/mock/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ preset, mailbox })
      });
      const out = await res.json();
      document.getElementById('statusMsg').textContent = 'Terkirim ke ' + mailbox + ': ' + out.message.subject + ' — sekarang klik Sinkronkan di /profile!';
      refresh();
    }
    async function sendCustom() {
      const mailbox = document.getElementById('mailbox').value;
      const from = document.getElementById('cFrom').value;
      const subject = document.getElementById('cSubj').value;
      const bodyText = document.getElementById('cBody').value;
      await fetch('/api/mock/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mailbox, from, subject, bodyText })
      });
      document.getElementById('statusMsg').textContent = 'Email custom terkirim ke ' + mailbox;
      refresh();
    }
    refresh();
    setInterval(refresh, 3000);
  </script>
</body>
</html>`;
}

function bearerEmail(request: Request): string | null {
  const auth = request.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const token = auth.slice("Bearer ".length).trim();
  return accessTokens.get(token)?.email ?? null;
}

const server = Bun.serve({
  port: PORT,
  async fetch(request) {
    const url = new URL(request.url);
    const { pathname } = url;

    /* Web UI (ala Mailpit) */
    if (request.method === "GET" && pathname === "/") {
      return new Response(renderMailpitUi(), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    /* Mock Admin/Simulator APIs */
    if (request.method === "GET" && pathname === "/api/mock/state") {
      return Response.json({
        accounts: DEFAULT_ACCOUNTS,
        messages,
        pushLog,
        invalidGrantAccounts: [...invalidGrantAccounts],
      });
    }

    if (request.method === "POST" && pathname === "/api/mock/messages") {
      const body = (await request.json()) as {
        preset?: string;
        mailbox?: string;
        from?: string;
        subject?: string;
        bodyText?: string;
      };
      const mailbox = (body.mailbox || DEFAULT_ACCOUNTS[0]!).trim().toLowerCase();
      const payload = body.preset
        ? presetPayload(body.preset, mailbox)
        : {
            mailbox,
            from: body.from || "BCA <bca@bca.co.id>",
            subject: body.subject || "Notifikasi Transaksi",
            bodyText: body.bodyText || "",
          };
      if (!payload) return Response.json({ error: "Unknown preset" }, { status: 400 });
      const created = addEmail(payload);
      return Response.json({ message: created }, { status: 201 });
    }

    if (request.method === "POST" && pathname === "/api/mock/push") {
      const body = (await request.json()) as Partial<MockPushNotification>;
      const entry: MockPushNotification = {
        id: randomUUID(),
        title: body.title || "Financial Diary",
        body: body.body || "",
        url: body.url || "/transactions",
        tag: body.tag || "mock",
        deviceCount: Number(body.deviceCount ?? 0),
        sentAt: body.sentAt || new Date().toISOString(),
      };
      pushLog.unshift(entry);
      return Response.json({ ok: true, entry }, { status: 201 });
    }

    if (request.method === "POST" && pathname === "/api/mock/reset") {
      messages.length = 0;
      pushLog.length = 0;
      invalidGrantAccounts.clear();
      return Response.json({ ok: true });
    }

    /* Mock Google OAuth */
    if (request.method === "GET" && pathname === "/o/oauth2/v2/auth") {
      const redirectUri = url.searchParams.get("redirect_uri") || `${APP_BASE}/api/integrations/gmail/callback`;
      const state = url.searchParams.get("state") || "";
      return new Response(renderOAuthPage(redirectUri, state), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    if (request.method === "POST" && pathname === "/o/oauth2/v2/approve") {
      const form = await request.formData();
      const redirectUri = String(form.get("redirect_uri") || `${APP_BASE}/api/integrations/gmail/callback`);
      const state = String(form.get("state") || "");
      const email = String(form.get("email") || DEFAULT_ACCOUNTS[0]!).trim().toLowerCase();
      const code = `mock-code-${randomUUID()}`;
      authCodes.set(code, { email });
      const target = new URL(redirectUri);
      target.searchParams.set("code", code);
      target.searchParams.set("state", state);
      return Response.redirect(target.toString(), 302);
    }

    if (request.method === "POST" && pathname === "/oauth2/token") {
      const raw = await request.text();
      const params = new URLSearchParams(raw);
      const grantType = params.get("grant_type");
      if (grantType === "authorization_code") {
        const code = params.get("code") || "";
        const entry = authCodes.get(code);
        if (!entry) {
          return Response.json({ error: "invalid_grant", error_description: "Invalid code" }, { status: 400 });
        }
        authCodes.delete(code);
        const accessToken = `mock-at-${randomUUID()}`;
        const refreshToken = `mock-rt-${randomUUID()}`;
        accessTokens.set(accessToken, { email: entry.email });
        refreshTokens.set(refreshToken, { email: entry.email });
        return Response.json({
          access_token: accessToken,
          refresh_token: refreshToken,
          expires_in: 3600,
          scope: "https://www.googleapis.com/auth/gmail.readonly openid email",
          token_type: "Bearer",
        });
      }
      if (grantType === "refresh_token") {
        const rt = params.get("refresh_token") || "";
        const entry = refreshTokens.get(rt);
        if (!entry || invalidGrantAccounts.has(entry.email)) {
          return Response.json({ error: "invalid_grant", error_description: "Token revoked" }, { status: 400 });
        }
        const accessToken = `mock-at-${randomUUID()}`;
        accessTokens.set(accessToken, { email: entry.email });
        return Response.json({
          access_token: accessToken,
          expires_in: 3600,
          token_type: "Bearer",
        });
      }
      return Response.json({ error: "unsupported_grant_type" }, { status: 400 });
    }

    if (request.method === "POST" && pathname === "/oauth2/revoke") {
      const params = new URLSearchParams(await request.text());
      const token = params.get("token") || "";
      accessTokens.delete(token);
      refreshTokens.delete(token);
      return Response.json({ ok: true });
    }

    /* Mock Gmail REST API */
    if (pathname.startsWith("/gmail/v1/users/me")) {
      const email = bearerEmail(request);
      if (!email) {
        return Response.json({ error: { status: "UNAUTHENTICATED", message: "Invalid token" } }, { status: 401 });
      }
      const subPath = pathname.slice("/gmail/v1/users/me".length);

      if (request.method === "GET" && subPath === "/profile") {
        return Response.json({ emailAddress: email, historyId: String(historyCounter) });
      }
      if (request.method === "POST" && subPath === "/watch") {
        return Response.json({
          historyId: String(historyCounter),
          expiration: String(Date.now() + 7 * 86_400_000),
        });
      }
      if (request.method === "POST" && subPath === "/stop") {
        return Response.json({});
      }
      if (request.method === "GET" && subPath === "/messages") {
        const list = messages
          .filter((m) => m.mailbox === email)
          .slice(0, 25)
          .map((m) => ({ id: m.id, threadId: m.threadId }));
        return Response.json({ messages: list });
      }
      if (request.method === "GET" && subPath.startsWith("/messages/")) {
        const id = decodeURIComponent(subPath.slice("/messages/".length));
        const found = messages.find((m) => m.id === id && m.mailbox === email);
        if (!found) return Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });
        return Response.json({
          id: found.id,
          threadId: found.threadId,
          internalDate: String(found.internalDateMs),
          snippet: found.snippet,
          payload: {
            mimeType: "text/plain",
            headers: [
              { name: "From", value: found.from },
              { name: "Subject", value: found.subject },
            ],
            body: { data: toBase64Url(found.bodyText) },
          },
        });
      }
    }

    return Response.json({ error: "Not found" }, { status: 404 });
  },
});

console.log(`[gmail-mock] Listening on http://localhost:${server.port} (App: ${APP_BASE})`);
