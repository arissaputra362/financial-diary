import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { respondError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const status = await session.notifications.list({
      userId: session.userId,
      householdId: session.householdId,
    });
    const response = NextResponse.json({
      publicKey: status.publicKey,
      enabled: status.enabled,
    });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
