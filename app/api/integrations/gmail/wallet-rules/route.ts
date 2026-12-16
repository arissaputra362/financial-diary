import { NextResponse } from "next/server";
import { authenticatedRequest } from "@/lib/server/auth";
import { createGmailWalletRuleSchema } from "@/lib/server/contracts/gmail";
import { parseJson, respondError, validationError } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const status = await session.gmailIntegration.getStatus({
      userId: session.userId,
      householdId: session.householdId,
    });
    const response = NextResponse.json({ walletRules: status.walletRules });
    await setSessionCookie(response, session.sessionId, session.userId);
    return response;
  } catch (error) {
    return respondError(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const session = await authenticatedRequest({ approvedOnly: true });
    const parsed = createGmailWalletRuleSchema.safeParse(await parseJson(request));
    if (!parsed.success) throw validationError(parsed.error);
    const result = await session.gmailIntegration.createWalletRule(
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
