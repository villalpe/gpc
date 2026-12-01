import { backendGet, backendPost } from "@/lib/backend-proxy";

export async function GET() {
  const response = await backendGet("/integrations/cargobase/manual-shipments/");
  return new Response(response.body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
}

export async function POST(request: Request) {
  const response = await backendPost("/integrations/cargobase/manual-shipments/", await request.json());
  return new Response(response.body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
}
