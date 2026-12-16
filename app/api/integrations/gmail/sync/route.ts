import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { gmailSyncRequestSchema } from "@/lib/server/contracts/gmail";
import { badRequest } from "@/lib/server/errors";
import { respondError, validationError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const raw = await request.text();
    let body: unknown = {};
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        throw badRequest("INVALID_JSON", "Format data tidak valid.");
      }
    }
    const parsed = gmailSyncRequestSchema.safeParse(body);
    if (!parsed.success) throw validationError(parsed.error);
    const result = await session.gmailSync.syncManual(
      { userId: session.userId, householdId: session.householdId },
      parsed.data.connectionId,
    );
    const response = NextResponse.json(result);
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
