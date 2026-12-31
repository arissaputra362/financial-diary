import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { parseBillsQuery, parseCreateRecurringBill, parseJson, respondError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const query = parseBillsQuery(new URL(request.url).searchParams);
    const actor = { userId: session.userId, householdId: session.householdId, role: session.role };
    const bills = await session.bills.list(actor, query.scope ?? "all");
    const response = NextResponse.json({ bills });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const input = parseCreateRecurringBill(await parseJson(request));
    const actor = { userId: session.userId, householdId: session.householdId, role: session.role };
    const bill = await session.bills.create(actor, input);
    const response = NextResponse.json({ bill }, { status: 201 });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
