import { backendGet, backendPut } from "@/lib/backend-proxy";

type Context = { params: Promise<{ cbNumber: string }> };

async function path(context: Context) {
  const { cbNumber } = await context.params;
  return /^S\d{9}$/.test(cbNumber) ? `/integrations/dhl/preferences/${cbNumber}/` : null;
}

export async function GET(_request: Request, context: Context) {
  const target = await path(context);
  if (!target) return Response.json({ detail: "CB inválido." }, { status: 400 });
  const response = await backendGet(target);
  return new Response(response.body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
}

export async function PUT(request: Request, context: Context) {
  const target = await path(context);
  if (!target) return Response.json({ detail: "CB inválido." }, { status: 400 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ detail: "Solicitud inválida." }, { status: 400 });
  }
  const response = await backendPut(target, body);
  return new Response(response.body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
}
