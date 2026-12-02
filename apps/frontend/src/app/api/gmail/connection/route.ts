import { backendGet } from "@/lib/backend-proxy";

export async function GET() {
  const response = await backendGet("/integrations/gmail/connection/");
  return new Response(response.body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
}
