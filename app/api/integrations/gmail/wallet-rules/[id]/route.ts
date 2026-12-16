import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { pathParam, respondError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const id = pathParam((await context.params).id);
    const result = await session.gmailIntegration.deleteWalletRule(
      { userId: session.userId, householdId: session.householdId },
      id,
    );
    const response = NextResponse.json(result.body, { status: result.status });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
