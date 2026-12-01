import { backendGet, backendPut } from "@/lib/backend-proxy";

type Context = { params: Promise<{ shipmentId: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { shipmentId } = await params;
  if (!/^\d+$/.test(shipmentId)) return Response.json({ detail: "CB inválido." }, { status: 400 });
  const response = await backendGet(`/integrations/cargobase/manual-shipments/${shipmentId}/proof/`);
  return new Response(response.body, {
    status: response.status,
    headers: {
      "Content-Type": response.headers.get("content-type") ?? "application/octet-stream",
      "Content-Disposition": response.headers.get("content-disposition") ?? "attachment",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}

export async function PUT(request: Request, { params }: Context) {
  const { shipmentId } = await params;
  if (!/^\d+$/.test(shipmentId)) return Response.json({ detail: "CB inválido." }, { status: 400 });
  const response = await backendPut(
    `/integrations/cargobase/manual-shipments/${shipmentId}/proof/`,
    await request.json()
  );
  return new Response(response.body, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
  });
}
