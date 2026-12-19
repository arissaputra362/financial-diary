import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { updateGmailConnectionSchema } from "@/lib/server/contracts/gmail";
import { parseJson, pathParam, respondError, validationError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const id = pathParam((await context.params).id);
    const parsed = updateGmailConnectionSchema.safeParse(await parseJson(request));
    if (!parsed.success) throw validationError(parsed.error);
    const result = await session.gmailIntegration.updateSettings(
      { userId: session.userId, householdId: session.householdId },
      id,
      parsed.data,
    );
    const response = NextResponse.json(result.body, { status: result.status });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const id = pathParam((await context.params).id);
    const result = await session.gmailIntegration.disconnect(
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
