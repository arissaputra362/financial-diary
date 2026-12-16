import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { gmailItemsQuerySchema } from "@/lib/server/contracts/gmail";
import { respondError, validationError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const parsed = gmailItemsQuerySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    );
    if (!parsed.success) throw validationError(parsed.error);
    const items = await session.gmailSync.listItems(
      { userId: session.userId, householdId: session.householdId },
      parsed.data,
    );
    const response = NextResponse.json({ items });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
