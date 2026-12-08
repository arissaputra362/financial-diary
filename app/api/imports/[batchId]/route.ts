import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import {
  parseGetImportBatchQuery,
  parseJson,
  parseRequiredIdempotencyKey,
  parseUpdateImportBatchWallet,
  pathParam,
  respondError,
} from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ batchId: string }> },
): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const params = await context.params;
    const batchId = pathParam(params.batchId);
    const query = parseGetImportBatchQuery(new URL(request.url).searchParams);
    const actor = {
      userId: session.userId,
      householdId: session.householdId,
      role: session.role,
    };

    const result = await session.imports.getBatch(actor, batchId, query);
    const response = NextResponse.json(result.body, { status: result.status });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ batchId: string }> },
): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const idempotencyKey = parseRequiredIdempotencyKey(request);
    const params = await context.params;
    const batchId = pathParam(params.batchId);
    const input = parseUpdateImportBatchWallet(await parseJson(request));
    const actor = {
      userId: session.userId,
      householdId: session.householdId,
      role: session.role,
    };

    const result = await session.imports.updateBatchWallet(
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
