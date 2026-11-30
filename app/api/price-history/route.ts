import type { NextRequest } from "next/server";
import { assetAllocation } from "@/app/config";
import {
  getHistorySeries,
  getIntradaySeries,
  HORIZONS,
  type Horizon,
} from "@/lib/performance";
import { listedCodes, yahooSymbol } from "@/lib/quotes";

/** Price series for the hover chart: `?code=ITUB3&range=1d|1|5|10|15`. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code")?.trim() ?? "";
  const range = request.nextUrl.searchParams.get("range") ?? "";

  // Only assets in the portfolio (and USDBRL) are served.
  const symbol =
    code === "USDBRL"
      ? "USDBRL=X"
      : listedCodes(assetAllocation).includes(code)
        ? yahooSymbol(code)
        : null;
  const years = Number(range) as Horizon;
  const valid = range === "1d" || HORIZONS.includes(years);
  if (!symbol || !valid) {
    return Response.json({ error: "Ativo ou período inválido." }, { status: 400 });
  }

  try {
    const series =
      range === "1d"
        ? await getIntradaySeries(symbol)
        : await getHistorySeries(symbol, years);
    return Response.json(series);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao buscar preços.";
    return Response.json({ error: message }, { status: 502 });
  }
}
