import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import {
  parseConfirmImportBatch,
  parseJson,
  parseRequiredIdempotencyKey,
  pathParam,
  respondError,
} from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  context: { params: Promise<{ batchId: string }> },
): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const idempotencyKey = parseRequiredIdempotencyKey(request);
    const params = await context.params;
    const batchId = pathParam(params.batchId);
    const input = parseConfirmImportBatch(await parseJson(request));
    const actor = {
      userId: session.userId,
      householdId: session.householdId,
      role: session.role,
    };

    const result = await session.imports.confirmBatch(
      actor,
      batchId,
      input,
      idempotencyKey,
    );
    const response = NextResponse.json(result.body, { status: result.status });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
