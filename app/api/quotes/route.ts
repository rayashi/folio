import { assetAllocation } from "@/app/config";
import { fetchMarketData, listedCodes } from "@/lib/quotes";

export async function GET() {
  try {
    const market = await fetchMarketData(listedCodes(assetAllocation));
    return Response.json(market);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao buscar cotações.";
    return Response.json({ error: message }, { status: 502 });
  }
}
