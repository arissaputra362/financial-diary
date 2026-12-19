import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { jwtVerify, createRemoteJWKSet } = vi.hoisted(() => ({
  jwtVerify: vi.fn(),
  createRemoteJWKSet: vi.fn(() => "jwks"),
}));

vi.mock("jose", () => ({
  createRemoteJWKSet,
  jwtVerify,
}));

vi.mock("@/lib/server/auth", () => ({
  createServices: vi.fn(),
}));

import { createServices } from "@/lib/server/auth";
import { POST as webhookPost } from "./route";
import { GET as cronGet } from "../../cron/gmail-maintenance/route";

const syncFromWebhook = vi.fn(async () => ({
  processed: 0,
  autoSaved: 0,
  needsReview: 0,
  skipped: 0,
  failed: 0,
}));
const runDailyMaintenance = vi.fn(async () => ({ renewed: 0, synced: 0, purged: 0 }));

function pubsubRequest(payload: unknown, authorization?: string): Request {
  return new Request("http://localhost/api/webhooks/gmail", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(authorization ? { authorization } : {}),
    },
    body: JSON.stringify({
      message: {
        data: Buffer.from(JSON.stringify(payload)).toString("base64"),
      },
    }),
  });
}

const ENV_KEYS = [
  "GMAIL_WEBHOOK_AUDIENCE",
  "GMAIL_PUBSUB_SA_EMAIL",
  "CRON_SECRET",
] as const;
const ORIGINAL_ENV: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

beforeAll(() => {
  process.env.GMAIL_WEBHOOK_AUDIENCE = "https://fintest.example/api/webhooks/gmail";
  process.env.GMAIL_PUBSUB_SA_EMAIL = "gmail-push@fintest.iam.gserviceaccount.com";
  process.env.CRON_SECRET = "cron-secret-123456";
});

afterAll(() => {
  for (const key of ENV_KEYS) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
});

describe("POST /api/webhooks/gmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createServices).mockReturnValue({
      gmailSync: { syncFromWebhook, runDailyMaintenance },
    } as unknown as ReturnType<typeof createServices>);
  });

  it("rejects a request without a Google OIDC bearer token (401)", async () => {
    const response = await webhookPost(pubsubRequest({ emailAddress: "a@gmail.com", historyId: "1" }));
    expect(response.status).toBe(401);
    expect(syncFromWebhook).not.toHaveBeenCalled();
  });

  it("rejects an invalid OIDC token (401)", async () => {
    jwtVerify.mockRejectedValueOnce(new Error("bad signature"));
    const response = await webhookPost(
      pubsubRequest({ emailAddress: "a@gmail.com", historyId: "1" }, "Bearer broken-token"),
    );
    expect(response.status).toBe(401);
    expect(syncFromWebhook).not.toHaveBeenCalled();
  });

  it("rejects a token from the wrong service account or unverified email (401)", async () => {
    jwtVerify.mockResolvedValueOnce({
      payload: {
        email: "attacker@example.com",
        email_verified: true,
      },
    });
    const response = await webhookPost(
      pubsubRequest({ emailAddress: "a@gmail.com", historyId: "1" }, "Bearer token"),
    );
    expect(response.status).toBe(401);

    jwtVerify.mockResolvedValueOnce({
      payload: {
        email: process.env.GMAIL_PUBSUB_SA_EMAIL,
        email_verified: false,
      },
    });
    const unverified = await webhookPost(
      pubsubRequest({ emailAddress: "a@gmail.com", historyId: "1" }, "Bearer token"),
    );
    expect(unverified.status).toBe(401);
  });

  it("accepts a valid Pub/Sub push and calls syncFromWebhook with email + historyId", async () => {
    jwtVerify.mockResolvedValueOnce({
      payload: {
        email: process.env.GMAIL_PUBSUB_SA_EMAIL,
        email_verified: true,
      },
    });
    const response = await webhookPost(
      pubsubRequest({ emailAddress: "aris@gmail.com", historyId: 123456 }, "Bearer valid-token"),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(syncFromWebhook).toHaveBeenCalledWith("aris@gmail.com", "123456");
  });

  it("returns 400 for a malformed Pub/Sub payload", async () => {
    jwtVerify.mockResolvedValueOnce({
      payload: { email: process.env.GMAIL_PUBSUB_SA_EMAIL, email_verified: true },
    });
    const response = await webhookPost(
      new Request("http://localhost/api/webhooks/gmail", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer valid-token" },
        body: JSON.stringify({ message: { data: "not-base64-json" } }),
      }),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "INVALID_PUBSUB_MESSAGE" },
    });
  });
});

describe("GET /api/cron/gmail-maintenance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createServices).mockReturnValue({
      gmailSync: { syncFromWebhook, runDailyMaintenance },
    } as unknown as ReturnType<typeof createServices>);
  });

  const request = (authorization?: string) =>
    new Request("http://localhost/api/cron/gmail-maintenance", {
      headers: authorization ? { authorization } : {},
    });

  it("rejects missing or wrong CRON_SECRET (401)", async () => {
    expect((await cronGet(request())).status).toBe(401);
    expect((await cronGet(request("Bearer wrong-secret"))).status).toBe(401);
    expect(runDailyMaintenance).not.toHaveBeenCalled();
  });

  it("runs daily maintenance with the correct bearer secret", async () => {
    const response = await cronGet(request("Bearer cron-secret-123456"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ renewed: 0, synced: 0, purged: 0 });
    expect(runDailyMaintenance).toHaveBeenCalledTimes(1);
  });
});
