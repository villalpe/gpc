import { NextResponse } from "next/server";
import { backendGet, backendPost } from "@/lib/backend-proxy";

export async function GET() {
  try {
    const response = await backendGet("/integrations/fedex/commodity-templates/");
    return NextResponse.json(await response.json(), { status: response.status });
  } catch (error) {
    console.error("GET FedEx commodity templates:", error);
    return NextResponse.json({ detail: "No se pudieron cargar las mercancías guardadas." }, { status: 502 });
  }
}

export async function POST(request: Request) {
  try {
    const response = await backendPost("/integrations/fedex/commodity-templates/", await request.json());
    return NextResponse.json(await response.json(), { status: response.status });
  } catch (error) {
    console.error("POST FedEx commodity template:", error);
    return NextResponse.json({ detail: "No se pudo guardar la mercancía." }, { status: 502 });
  }
}
