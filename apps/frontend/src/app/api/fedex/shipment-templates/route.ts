import { NextResponse } from "next/server";
import { backendGet } from "@/lib/backend-proxy";

export async function GET() {
  try {
    const response = await backendGet("/integrations/fedex/shipment-templates/");
    return NextResponse.json(await response.json(), { status: response.status });
  } catch (error) {
    console.error("GET FedEx shipment templates:", error);
    return NextResponse.json({ detail: "No se pudieron cargar las plantillas." }, { status: 502 });
  }
}
