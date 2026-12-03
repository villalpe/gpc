import { NextRequest, NextResponse } from "next/server";
import { backendPost } from "@/lib/backend-proxy";

export async function POST(request: NextRequest) {
  const response = await backendPost("/integrations/gmail/oauth/start/");
  const result = new NextResponse(response.body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
  if (response.ok) {
    const body = await request.json().catch(() => null) as { return_to?: unknown } | null;
    const returnTo = body?.return_to;
    if (
      typeof returnTo === "string" &&
      returnTo.startsWith("/") &&
      !returnTo.startsWith("//") &&
      !returnTo.includes("\\") &&
      !/[\u0000-\u001f]/.test(returnTo)
    ) {
      result.cookies.set("gpc_gmail_return_to", returnTo, {
        httpOnly: true,
        sameSite: "lax",
        secure: request.nextUrl.protocol === "https:",
        maxAge: 600,
        path: "/api/gmail/oauth/callback",
      });
    }
  }
  return result;
}
