import type { NextRequest } from "next/server";
import { FundamentalsError, getFundamentals } from "@/lib/fundamentals";

export async function GET(request: NextRequest) {
  const ticker = request.nextUrl.searchParams.get("ticker")?.trim();
  if (!ticker || !/^[A-Za-z0-9.-]{1,10}$/.test(ticker)) {
    return Response.json({ error: "Ticker inválido." }, { status: 400 });
  }
  try {
    const result = await getFundamentals(ticker);
    return result.ok
      ? Response.json(result.fundamentals)
      : Response.json({ error: result.error }, { status: 404 });
  } catch (error) {
    const status = error instanceof FundamentalsError ? error.status : 502;
    const message =
      error instanceof Error ? error.message : "Falha ao buscar fundamentos.";
    return Response.json({ error: message }, { status });
  }
}
