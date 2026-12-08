import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import {
  parseRequiredIdempotencyKey,
  parseUploadImportForm,
  respondError,
} from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const idempotencyKey = parseRequiredIdempotencyKey(request);
    const input = await parseUploadImportForm(request);
    const actor = {
      userId: session.userId,
      householdId: session.householdId,
      role: session.role,
    };

    const result = await session.imports.uploadAndParse(actor, input, idempotencyKey);
    const response = NextResponse.json(result.body, { status: result.status });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
