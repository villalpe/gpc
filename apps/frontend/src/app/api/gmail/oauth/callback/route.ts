import { NextRequest, NextResponse } from "next/server";
import { backendPost } from "@/lib/backend-proxy";

function resultRedirect(request: NextRequest, result: string, value: string) {
  const returnTo = request.cookies.get("gpc_gmail_return_to")?.value;
  const safeReturnTo = returnTo &&
    returnTo.startsWith("/") &&
    !returnTo.startsWith("//") &&
    !returnTo.includes("\\")
    ? returnTo
    : "/envios/mis-envios";
  const target = new URL(safeReturnTo, request.url);
  target.searchParams.set(result, value);
  const response = NextResponse.redirect(target);
  response.cookies.delete("gpc_gmail_return_to");
  return response;
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const oauthError = request.nextUrl.searchParams.get("error");

  if (oauthError) {
    const safeError = oauthError === "access_denied" ? "authorization_denied" : "authorization_failed";
    return resultRedirect(request, "gmail_error", safeError);
  }
  if (!code || !state) {
    return resultRedirect(request, "gmail_error", "missing_callback_data");
  }

  try {
    const response = await backendPost("/integrations/gmail/oauth/callback/", { code, state });
    if (!response.ok) {
      return resultRedirect(request, "gmail_error", "connection_failed");
    }
    return resultRedirect(request, "gmail_connected", "1");
  } catch (error) {
    console.error("Gmail OAuth callback failed:", error);
    return resultRedirect(request, "gmail_error", "connection_failed");
  }
}
