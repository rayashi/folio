import { assetAllocation } from "@/app/config";
import { getPastPrices, type PastPrices } from "@/lib/performance";
import { listedCodes, yahooSymbol } from "@/lib/quotes";

/** Past closes (1/5/10/15 years ago) for every listed asset and USDBRL. */
export async function GET() {
  const symbols: Array<[key: string, symbol: string]> = [
    ...listedCodes(assetAllocation).map((code): [string, string] => [
      code,
      yahooSymbol(code),
    ]),
    ["USDBRL", "USDBRL=X"],
  ];

  const settled = await Promise.allSettled(
    symbols.map(([, symbol]) => getPastPrices(symbol)),
  );

  // Assets whose history failed are left out; the UI shows a dash for them.
  const prices: Record<string, PastPrices> = {};
  settled.forEach((result, index) => {
    if (result.status === "fulfilled") prices[symbols[index][0]] = result.value;
  });

  if (Object.keys(prices).length === 0) {
    return Response.json(
      { error: "Não foi possível buscar o histórico de preços." },
      { status: 502 },
    );
  }
  return Response.json({ prices });
}
