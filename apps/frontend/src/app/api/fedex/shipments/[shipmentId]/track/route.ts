import { NextResponse } from "next/server";
import { backendPost } from "@/lib/backend-proxy";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ shipmentId: string }> }
) {
  const { shipmentId } = await params;
  if (!/^\d+$/.test(shipmentId)) {
    return NextResponse.json({ detail: "Identificador de guía inválido." }, { status: 400 });
  }

  try {
    const upstream = await backendPost(`/integrations/fedex/shipments/${shipmentId}/track/`, {});
    const data = await upstream.json().catch(() => ({}));
    return NextResponse.json(data, { status: upstream.status });
  } catch (error) {
    console.error("POST /api/fedex/shipments/[shipmentId]/track error:", error);
    return NextResponse.json(
      { detail: "No se pudo actualizar el rastreo FedEx." },
      { status: 500 }
    );
  }
}
