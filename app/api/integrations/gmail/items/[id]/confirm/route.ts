import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { confirmGmailItemSchema } from "@/lib/server/contracts/gmail";
import {
  parseJson,
  pathParam,
  respondError,
  validationError,
} from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const id = pathParam((await context.params).id);
    const parsed = confirmGmailItemSchema.safeParse(await parseJson(request));
    if (!parsed.success) throw validationError(parsed.error);
    const result = await session.gmailSync.confirmItem(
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
