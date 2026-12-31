import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { parseCreateQuickTemplate, parseJson, respondError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const actor = { userId: session.userId, householdId: session.householdId, role: session.role };
    const templates = await session.templates.list(actor);
    const response = NextResponse.json({ templates });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const input = parseCreateQuickTemplate(await parseJson(request));
    const actor = { userId: session.userId, householdId: session.householdId, role: session.role };
    const template = await session.templates.create(actor, input);
    const response = NextResponse.json({ template }, { status: 201 });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
