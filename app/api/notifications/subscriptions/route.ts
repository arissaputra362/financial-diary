import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import {
  pushPreferencesSchema,
  pushSubscriptionInputSchema,
  pushUnsubscribeSchema,
} from "@/lib/server/contracts/notifications";
import { parseJson, respondError, validationError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const status = await session.notifications.list({
      userId: session.userId,
      householdId: session.householdId,
    });
    const response = NextResponse.json({
      subscriptions: status.subscriptions,
      preferences: status.preferences,
    });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const parsed = pushSubscriptionInputSchema.safeParse(await parseJson(request));
    if (!parsed.success) throw validationError(parsed.error);
    const result = await session.notifications.subscribe(
      { userId: session.userId, householdId: session.householdId },
      parsed.data,
    );
    const response = NextResponse.json(result.body, { status: result.status });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}

export async function PATCH(request: Request): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const parsed = pushPreferencesSchema.safeParse(await parseJson(request));
    if (!parsed.success) throw validationError(parsed.error);
    const result = await session.notifications.updatePreferences(
      { userId: session.userId, householdId: session.householdId },
      parsed.data,
    );
    const response = NextResponse.json(result.body, { status: result.status });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}

export async function DELETE(request: Request): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const parsed = pushUnsubscribeSchema.safeParse(await parseJson(request));
    if (!parsed.success) throw validationError(parsed.error);
    const result = await session.notifications.unsubscribe(
      { userId: session.userId, householdId: session.householdId },
      parsed.data.endpoint,
    );
    const response = NextResponse.json(result.body, { status: result.status });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}
