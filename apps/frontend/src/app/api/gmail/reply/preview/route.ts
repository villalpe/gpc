import { NextRequest } from "next/server";
import { backendGet } from "@/lib/backend-proxy";

export async function GET(request: NextRequest) {
  const cb = request.nextUrl.searchParams.get("cb_number")?.trim().toUpperCase() ?? "";
  const messageId = request.nextUrl.searchParams.get("message_id")?.trim() ?? "";
  if (!/^S\d{9}$/.test(cb) || !/^[A-Za-z0-9_-]{1,64}$/.test(messageId)) {
    return Response.json({ detail: "Datos de respuesta inválidos." }, { status: 400 });
  }
  const response = await backendGet(
    `/integrations/gmail/reply/preview/?cb_number=${encodeURIComponent(cb)}` +
      `&message_id=${encodeURIComponent(messageId)}`
  );
  return new Response(response.body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
}
