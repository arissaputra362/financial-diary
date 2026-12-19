import { NextResponse } from "next/server";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { createServices } from "@/lib/server/auth";
import { AppError, badRequest, unauthorized } from "@/lib/server/errors";
import { parseJson, respondError } from "@/lib/server/http";

export const runtime = "nodejs";
export const maxDuration = 30;

const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

async function verifyPubSubToken(authorization: string | null): Promise<void> {
  const audience = process.env.GMAIL_WEBHOOK_AUDIENCE;
  const serviceAccountEmail = process.env.GMAIL_PUBSUB_SA_EMAIL;
  if (!audience || !serviceAccountEmail) {
    throw new Error("Gmail webhook verification is not configured.");
  }
  if (!authorization || !authorization.startsWith("Bearer ")) throw unauthorized();
  const token = authorization.slice("Bearer ".length).trim();
  if (!token) throw unauthorized();
  try {
    const { payload } = await jwtVerify(token, GOOGLE_JWKS, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience,
    });
    if (
      payload.email !== serviceAccountEmail ||
      payload.email_verified !== true
    ) {
      throw unauthorized();
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw unauthorized();
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    await verifyPubSubToken(request.headers.get("authorization"));
    const body = (await parseJson(request)) as {
      message?: { data?: unknown };
    };
    const encoded = body?.message?.data;
    if (typeof encoded !== "string" || encoded.length === 0) {
      throw badRequest("INVALID_PUBSUB_MESSAGE", "Pesan Pub/Sub tidak valid.");
    }
    let notification: { emailAddress?: unknown; historyId?: unknown };
    try {
      notification = JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) as {
        emailAddress?: unknown;
        historyId?: unknown;
      };
    } catch {
      throw badRequest("INVALID_PUBSUB_MESSAGE", "Pesan Pub/Sub tidak valid.");
    }
    if (typeof notification.emailAddress !== "string" || !notification.emailAddress) {
      throw badRequest("INVALID_PUBSUB_MESSAGE", "Pesan Pub/Sub tidak valid.");
    }
    const historyId =
      notification.historyId === undefined || notification.historyId === null
        ? "0"
        : String(notification.historyId);
    const services = createServices();
    await services.gmailSync.syncFromWebhook(notification.emailAddress, historyId);
    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    if (error instanceof Error && /not configured/i.test(error.message)) {
      return NextResponse.json(
        { error: { code: "WEBHOOK_NOT_CONFIGURED", message: "Webhook belum dikonfigurasi.", fieldErrors: null } },
        { status: 503 },
      );
    }
    return respondError(error);
  }
}
