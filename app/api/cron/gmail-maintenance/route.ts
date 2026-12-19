import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createServices } from "@/lib/server/auth";
import { unauthorized } from "@/lib/server/errors";
import { respondError } from "@/lib/server/http";

export const runtime = "nodejs";
export const maxDuration = 30;

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const secret = process.env.CRON_SECRET;
    const authorization = request.headers.get("authorization");
    if (!secret || !authorization || !authorization.startsWith("Bearer ")) {
      throw unauthorized();
    }
    const provided = authorization.slice("Bearer ".length).trim();
    if (!provided || !safeEqual(provided, secret)) throw unauthorized();
    const services = createServices();
    const result = await services.gmailSync.runDailyMaintenance();
    return NextResponse.json(result);
  } catch (error) {
    return respondError(error);
  }
}
