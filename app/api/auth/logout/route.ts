import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { respondError } from "@/lib/server/http";
import { clearSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function POST(request?: Request): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest();
    let endpoint: string | null = null;
    if (request) {
      try {
        const body = (await request.json()) as { endpoint?: unknown };
        if (typeof body?.endpoint === "string" && body.endpoint.length > 0) {
          endpoint = body.endpoint;
        }
      } catch {
        /* Logout without a push endpoint body is valid. */
      }
    }
    if (endpoint) {
      await session.notifications.unsubscribe(
        { userId: session.userId, householdId: session.householdId },
        endpoint,
      );
    }
    await session.auth.logout(session.sessionId);
    const response = new NextResponse(null, { status: 204 });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
