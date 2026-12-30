import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { idSchema } from "@/lib/server/contracts/transactions";
import { notFound } from "@/lib/server/errors";
import { pathParam, respondError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  context: { params: Promise<{ batchId: string }> },
): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const params = await context.params;
    const parsed = idSchema.safeParse(pathParam(params.batchId));
    if (!parsed.success) throw notFound("Penyesuaian tidak ditemukan.");
    const actor = { userId: session.userId, householdId: session.householdId, role: session.role };
    const result = await session.adjustments.undo(actor, parsed.data);
    const response = NextResponse.json(result.body, { status: result.status });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
