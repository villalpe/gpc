import { backendPost } from "@/lib/backend-proxy";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ detail: "Solicitud inválida." }, { status: 400 });
  }
  const response = await backendPost("/integrations/dhl/rates/", body);
  return new Response(response.body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
}
