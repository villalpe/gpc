import { NextRequest } from "next/server";
import { backendGet } from "@/lib/backend-proxy";

export async function GET(request: NextRequest) {
  const cb = request.nextUrl.searchParams.get("cb_number")?.trim().toUpperCase() ?? "";
  if (!/^S\d{9}$/.test(cb)) {
    return Response.json({ detail: "CB inválido (formato S#########)." }, { status: 400 });
  }
  const response = await backendGet(
    `/integrations/gmail/search/?cb_number=${encodeURIComponent(cb)}`
  );
  return new Response(response.body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
}
