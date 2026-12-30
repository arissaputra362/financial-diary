import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { createBalanceAdjustmentSchema } from "@/lib/server/contracts/adjustments";
import { validationError } from "@/lib/server/http";
import { parseIdempotencyKey, parseJson, respondError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const body = await parseJson(request);
    const parsed = createBalanceAdjustmentSchema.safeParse(body);
    if (!parsed.success) throw validationError(parsed.error);
    const idempotencyKey = parseIdempotencyKey(request);
    const actor = { userId: session.userId, householdId: session.householdId, role: session.role };
    const result = await session.adjustments.create(actor, parsed.data, idempotencyKey);
    const response = NextResponse.json(result.body, { status: result.status });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
