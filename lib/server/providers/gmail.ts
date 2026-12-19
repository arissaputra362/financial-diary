/* Gmail REST provider via fetch (ADR-009); read-only except watch/stop and OAuth. Tokens are never logged. */

export type GmailTokens = {
  accessToken: string;
  expiresAt: Date;
  refreshToken: string | null;
};

export type GmailMessageAttachment = {
  attachmentId: string;
  mimeType: string;
  filename: string;
  sizeBytes: number;
};

export type GmailRawMessage = {
  id: string;
  threadId: string | null;
  internalDate: Date;
  from: string;
  subject: string;
  snippet: string;
  bodyText: string;
  attachments: GmailMessageAttachment[];
};

export class GmailApiError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "GmailApiError";
  }
}

export interface GmailApiProvider {
  buildAuthUrl(state: string): string;
  exchangeCode(code: string): Promise<GmailTokens & { email: string }>;
  refreshAccessToken(refreshToken: string): Promise<GmailTokens>;
  revokeToken(token: string): Promise<void>;
  watchInbox(accessToken: string, topicName: string): Promise<{ historyId: string; expiration: Date }>;
  stopWatch(accessToken: string): Promise<void>;
  listHistoryMessages(
    accessToken: string,
    startHistoryId: string,
  ): Promise<{ messageIds: string[]; latestHistoryId: string }>;
  listRecentMessages(accessToken: string, query: string, maxResults: number): Promise<string[]>;
  getMessage(accessToken: string, messageId: string): Promise<GmailRawMessage>;
  getAttachment(accessToken: string, messageId: string, attachmentId: string): Promise<Uint8Array>;
}

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const GMAIL_SCOPE = `${GMAIL_READONLY_SCOPE} openid email`;
const ALLOWED_GRANTED_SCOPES = new Set([
  GMAIL_READONLY_SCOPE,
  "openid",
  "email",
  "https://www.googleapis.com/auth/userinfo.email",
]);

/* Dev-only loopback override for local UAT mock Gmail server; never active in production. */
function localMockBaseUrl(): string | null {
  if (process.env.NODE_ENV === "production") return null;
  const raw = process.env.GMAIL_MOCK_BASE_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol !== "http:" ||
      (parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1")
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function googleAuthUrl(): string {
  const mock = localMockBaseUrl();
  return mock ? `${mock}/o/oauth2/v2/auth` : GOOGLE_AUTH_URL;
}

function googleTokenUrl(): string {
  const mock = localMockBaseUrl();
  return mock ? `${mock}/oauth2/token` : GOOGLE_TOKEN_URL;
}

function googleRevokeUrl(): string {
  const mock = localMockBaseUrl();
  return mock ? `${mock}/oauth2/revoke` : GOOGLE_REVOKE_URL;
}

function gmailApiBase(): string {
  const mock = localMockBaseUrl();
  return mock ? `${mock}/gmail/v1/users/me` : GMAIL_API_BASE;
}

export function isGmailConfigured(): boolean {
  return Boolean(
    process.env.GMAIL_CLIENT_ID &&
      process.env.GMAIL_CLIENT_SECRET &&
      process.env.GMAIL_REDIRECT_URI &&
      process.env.GMAIL_TOKEN_ENCRYPTION_KEY,
  );
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new GmailApiError(`${name} is not configured.`, 500, "GMAIL_NOT_CONFIGURED");
  return value;
}

async function parseError(response: Response): Promise<{ code: string; message: string }> {
  try {
    const body = (await response.json()) as { error?: string | { message?: string; status?: string }; error_description?: string };
    if (typeof body.error === "string") {
      return {
        code: body.error,
        message: body.error_description ?? body.error,
      };
    }
    if (body.error && typeof body.error === "object") {
      return {
        code: body.error.status ?? "GMAIL_API_ERROR",
        message: body.error.message ?? `Gmail API error ${response.status}`,
      };
    }
  } catch {
    /* fall through to generic */
  }
  return { code: "GMAIL_API_ERROR", message: `Gmail API error ${response.status}` };
}

async function gmailRequest<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${gmailApiBase()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    const { code, message } = await parseError(response);
    if (response.status === 401) {
      throw new GmailApiError("Gmail authorization expired.", 401, "GMAIL_UNAUTHORIZED");
    }
    throw new GmailApiError(message, response.status, code);
  }
  return (await response.json()) as T;
}

function decodeBase64Url(data: string): Buffer {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCharCode(Number(code)));
}

export function htmlToText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|tr|li|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

type GmailPart = {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: Array<{ name?: string; value?: string }>;
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: GmailPart[];
};

function collectBodies(part: GmailPart, acc: { plain: string[]; html: string[]; attachments: GmailMessageAttachment[] }) {
  const mime = (part.mimeType ?? "").toLowerCase();
  const filename = part.filename ?? "";
  if (part.body?.attachmentId) {
    const isPdf = mime === "application/pdf" || filename.toLowerCase().endsWith(".pdf");
    const isImage = mime.startsWith("image/");
    if (isPdf || isImage) {
      acc.attachments.push({
        attachmentId: part.body.attachmentId,
        mimeType: mime || (isPdf ? "application/pdf" : "image/jpeg"),
        filename,
        sizeBytes: part.body.size ?? 0,
      });
    }
    return;
  }
  if (part.body?.data) {
    const decoded = decodeBase64Url(part.body.data).toString("utf8");
    if (mime === "text/plain") acc.plain.push(decoded);
    else if (mime === "text/html") acc.html.push(decoded);
  }
  for (const child of part.parts ?? []) collectBodies(child, acc);
}

function headerValue(headers: Array<{ name?: string; value?: string }> | undefined, name: string): string {
  return headers?.find((header) => header.name?.toLowerCase() === name.toLowerCase())?.value ?? "";
}

function truncateHeader(value: string, max: number): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

export function createGmailApiProvider(): GmailApiProvider {
  return {
    buildAuthUrl(state) {
      const clientId = requireEnv("GMAIL_CLIENT_ID");
      const redirectUri = requireEnv("GMAIL_REDIRECT_URI");
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: GMAIL_SCOPE,
        access_type: "offline",
        prompt: "consent",
        state,
      });
      return `${googleAuthUrl()}?${params.toString()}`;
    },

    async exchangeCode(code) {
      const body = new URLSearchParams({
        code,
        client_id: requireEnv("GMAIL_CLIENT_ID"),
        client_secret: requireEnv("GMAIL_CLIENT_SECRET"),
        redirect_uri: requireEnv("GMAIL_REDIRECT_URI"),
        grant_type: "authorization_code",
      });
      const response = await fetch(googleTokenUrl(), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      if (!response.ok) {
        const { code: errorCode, message } = await parseError(response);
        throw new GmailApiError(message, response.status, errorCode);
      }
      const payload = (await response.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        scope?: string;
      };
      if (!payload.access_token) {
        throw new GmailApiError("Google tidak mengirim token akses.", 502, "GMAIL_INVALID_TOKEN_RESPONSE");
      }
      if (payload.scope) {
        const granted = payload.scope.split(/\s+/).filter(Boolean);
        const hasReadonly = granted.includes(GMAIL_READONLY_SCOPE);
        const hasUnexpected = granted.some((scope) => !ALLOWED_GRANTED_SCOPES.has(scope));
        if (!hasReadonly || hasUnexpected) {
          throw new GmailApiError(
            "Izin Google yang diberikan tidak sesuai.",
            400,
            "GMAIL_SCOPE_MISMATCH",
          );
        }
      }
      const accessToken = payload.access_token;
      const profileResponse = await fetch(`${gmailApiBase()}/profile`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!profileResponse.ok) {
        const { code: errorCode, message } = await parseError(profileResponse);
        throw new GmailApiError(message, profileResponse.status, errorCode);
      }
      const profile = (await profileResponse.json()) as { emailAddress?: string };
      if (!profile.emailAddress) {
        throw new GmailApiError("Alamat Gmail tidak ditemukan.", 502, "GMAIL_EMAIL_MISSING");
      }
      return {
        accessToken,
        expiresAt: new Date(Date.now() + (payload.expires_in ?? 3600) * 1000),
        refreshToken: payload.refresh_token ?? null,
        email: profile.emailAddress.trim().toLowerCase(),
      };
    },

    async refreshAccessToken(refreshToken) {
      const body = new URLSearchParams({
        refresh_token: refreshToken,
        client_id: requireEnv("GMAIL_CLIENT_ID"),
        client_secret: requireEnv("GMAIL_CLIENT_SECRET"),
        grant_type: "refresh_token",
      });
      const response = await fetch(googleTokenUrl(), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      if (!response.ok) {
        const { code, message } = await parseError(response);
        throw new GmailApiError(message, response.status, code);
      }
      const payload = (await response.json()) as { access_token?: string; expires_in?: number };
      if (!payload.access_token) {
        throw new GmailApiError("Google tidak mengirim token akses.", 502, "GMAIL_INVALID_TOKEN_RESPONSE");
      }
      return {
        accessToken: payload.access_token,
        expiresAt: new Date(Date.now() + (payload.expires_in ?? 3600) * 1000),
        refreshToken: null,
      };
    },

    async revokeToken(token) {
      const body = new URLSearchParams({ token });
      const response = await fetch(googleRevokeUrl(), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      if (!response.ok && response.status !== 400) {
        const { code, message } = await parseError(response);
        throw new GmailApiError(message, response.status, code);
      }
    },

    async watchInbox(accessToken, topicName) {
      const payload = await gmailRequest<{ historyId?: string; expiration?: string }>(
        accessToken,
        "/watch",
        {
          method: "POST",
          body: JSON.stringify({ topicName, labelIds: ["INBOX"] }),
        },
      );
      if (!payload.historyId || !payload.expiration) {
        throw new GmailApiError("Respons watch Gmail tidak lengkap.", 502, "GMAIL_WATCH_INVALID");
      }
      return {
        historyId: String(payload.historyId),
        expiration: new Date(Number(payload.expiration)),
      };
    },

    async stopWatch(accessToken) {
      await gmailRequest<unknown>(accessToken, "/stop", { method: "POST", body: "{}" });
    },

    async listHistoryMessages(accessToken, startHistoryId) {
      const messageIds: string[] = [];
      let latestHistoryId = startHistoryId;
      let pageToken: string | undefined;
      let pageCount = 0;
      do {
        const params = new URLSearchParams({
          startHistoryId,
          historyTypes: "messageAdded",
          labelId: "INBOX",
          maxResults: "100",
        });
        if (pageToken) params.set("pageToken", pageToken);
        const payload = await gmailRequest<{
          historyId?: string;
          nextPageToken?: string;
          history?: Array<{ messagesAdded?: Array<{ message?: { id?: string } }> }>;
        }>(accessToken, `/history?${params.toString()}`);
        if (payload.historyId) latestHistoryId = String(payload.historyId);
        for (const entry of payload.history ?? []) {
          for (const added of entry.messagesAdded ?? []) {
            if (added.message?.id) messageIds.push(added.message.id);
          }
        }
        pageToken = payload.nextPageToken;
        pageCount += 1;
      } while (pageToken && pageCount < 5);
      return { messageIds: [...new Set(messageIds)], latestHistoryId };
    },

    async listRecentMessages(accessToken, query, maxResults) {
      const params = new URLSearchParams({
        q: query,
        maxResults: String(Math.max(1, Math.min(50, maxResults))),
      });
      const payload = await gmailRequest<{ messages?: Array<{ id?: string }> }>(
        accessToken,
        `/messages?${params.toString()}`,
      );
      return (payload.messages ?? [])
        .map((message) => message.id)
        .filter((id): id is string => Boolean(id));
    },

    async getMessage(accessToken, messageId) {
      const payload = await gmailRequest<{
        id?: string;
        threadId?: string;
        internalDate?: string;
        snippet?: string;
        payload?: GmailPart & { headers?: Array<{ name?: string; value?: string }> };
      }>(accessToken, `/messages/${encodeURIComponent(messageId)}?format=full`);
      const root = payload.payload ?? {};
      const bodies = { plain: [] as string[], html: [] as string[], attachments: [] as GmailMessageAttachment[] };
      collectBodies(root, bodies);
      const plain = bodies.plain.join("\n").trim();
      const fromHtml = bodies.html.length ? htmlToText(bodies.html.join("\n")) : "";
      const bodyText = (plain || fromHtml).slice(0, 20_000);
      const internalDateMs = Number(payload.internalDate);
      return {
        id: payload.id ?? messageId,
        threadId: payload.threadId ?? null,
        internalDate: Number.isFinite(internalDateMs) ? new Date(internalDateMs) : new Date(),
        from: truncateHeader(headerValue(root.headers, "From"), 255),
        subject: truncateHeader(headerValue(root.headers, "Subject"), 255),
        snippet: (payload.snippet ?? "").slice(0, 500),
        bodyText,
        attachments: bodies.attachments,
      };
    },

    async getAttachment(accessToken, messageId, attachmentId) {
      const payload = await gmailRequest<{ data?: string }>(
        accessToken,
        `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
      );
      if (!payload.data) {
        throw new GmailApiError("Lampiran Gmail kosong.", 502, "GMAIL_ATTACHMENT_EMPTY");
      }
      return new Uint8Array(decodeBase64Url(payload.data));
    },
  };
}
