import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { AppError } from "@/lib/server/errors";
import { respondError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<NextResponse> {
  let session;
  try {
    session = await authenticatedRequest({ approvedOnly: true });
  } catch (error) {
    return respondError(error);
  }

  const url = new URL(request.url);
  const oauthError = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  let target = "/profile?gmail=connected";
  try {
    if (oauthError) {
      throw new AppError({
        code: "GMAIL_OAUTH_DENIED",
        message: "Izin Google tidak diberikan.",
        statusCode: 400,
      });
    }
    if (!code || !state) {
      throw new AppError({
        code: "GMAIL_OAUTH_INVALID",
        message: "Permintaan izin Google tidak lengkap.",
        statusCode: 400,
      });
    }
    await session.gmailIntegration.handleOAuthCallback(
      { userId: session.userId, householdId: session.householdId },
      code,
      state,
    );
  } catch (error) {
    if (error instanceof AppError) {
      target = `/profile?gmail=error&code=${encodeURIComponent(error.code)}`;
    } else {
      console.error("[gmail] oauth callback failed", {
        name: error instanceof Error ? error.name : "unknown",
      });
      target = "/profile?gmail=error&code=GMAIL_OAUTH_FAILED";
    }
  }

  const response = NextResponse.redirect(new URL(target, request.url), 302);
  await setSessionCookie(response, session.sessionId, session.userId);
  return response;
}
