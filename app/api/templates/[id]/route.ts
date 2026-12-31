import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { idSchema } from "@/lib/server/contracts/transactions";
import { notFound } from "@/lib/server/errors";
import { parseJson, parseUpdateQuickTemplate, pathParam, respondError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const params = await context.params;
    const parsedId = idSchema.safeParse(pathParam(params.id));
    if (!parsedId.success) throw notFound("Tombol Catat 1-ketuk tidak ditemukan.");
    const input = parseUpdateQuickTemplate(await parseJson(request));
    const actor = { userId: session.userId, householdId: session.householdId, role: session.role };
    const template = await session.templates.update(actor, parsedId.data, input);
    const response = NextResponse.json({ template });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const params = await context.params;
    const parsedId = idSchema.safeParse(pathParam(params.id));
    if (!parsedId.success) throw notFound("Tombol Catat 1-ketuk tidak ditemukan.");
    const actor = { userId: session.userId, householdId: session.householdId, role: session.role };
    await session.templates.remove(actor, parsedId.data);
    const response = NextResponse.json({ ok: true });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
