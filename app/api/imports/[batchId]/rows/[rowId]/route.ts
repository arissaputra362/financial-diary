import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import {
  parseJson,
  parseRequiredIdempotencyKey,
  parseUpdateImportDraftRow,
  pathParam,
  respondError,
} from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ batchId: string; rowId: string }> },
): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const idempotencyKey = parseRequiredIdempotencyKey(request);
    const params = await context.params;
    const batchId = pathParam(params.batchId);
    const rowId = pathParam(params.rowId);
    const input = parseUpdateImportDraftRow(await parseJson(request));
    const actor = {
      userId: session.userId,
      householdId: session.householdId,
      role: session.role,
    };

    const result = await session.imports.updateRow(
      actor,
      batchId,
      rowId,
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
