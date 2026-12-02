import { backendPost } from "@/lib/backend-proxy";

export async function POST() {
  const response = await backendPost("/integrations/gmail/oauth/start/");
  return new Response(response.body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
}
