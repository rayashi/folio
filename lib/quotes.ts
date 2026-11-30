import type { AllocationInput } from "@/lib/portfolio";

export function isListedCode(code: string) {
  return /^[A-Z]{1,5}(\d{1,2})?$/.test(code);
}

export function yahooSymbol(code: string) {
  return /\d/.test(code) ? `${code}.SA` : code;
}

export function listedCodes(allocation: AllocationInput): string[] {
  const codes: string[] = [];
  const visit = (nodes: AllocationInput["classes"]) => {
    for (const node of nodes) {
      if (node.classes) visit(node.classes);
      for (const asset of node.assets ?? []) {
        if (isListedCode(asset.code)) codes.push(asset.code);
      }
    }
  };
  visit(allocation.classes);
  return codes;
}

type PriceQuote = {
  price: number;
  /** Change since the previous close, in percent. Null when unknown. */
  change: number | null;
};

async function fetchPrice(symbol: string): Promise<PriceQuote> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`;
  const response = await fetch(url, {
    cache: "no-store",
    headers: { "User-Agent": "folio" },
  });
  if (!response.ok) {
    throw new Error(`${symbol}: HTTP ${response.status}`);
  }
  const payload = (await response.json()) as {
    chart?: {
      result?: Array<{
        meta?: { regularMarketPrice?: number; chartPreviousClose?: number };
      }>;
    };
  };
  const meta = payload.chart?.result?.[0]?.meta;
  const price = meta?.regularMarketPrice;
  if (typeof price !== "number") {
    throw new Error(`${symbol}: sem cotação`);
  }
  const previous = meta?.chartPreviousClose;
  const change =
    typeof previous === "number" && previous > 0
      ? Math.round(((price - previous) / previous) * 10000) / 100
      : null;
  return { price, change };
}

export type MarketData = {
  quotes: Record<string, number>;
  /** Daily change in percent, keyed like `quotes`. Missing when unknown. */
  changes: Record<string, number>;
  /** Reais per one US dollar. */
  usdBrlRate: number;
  usdBrlChange: number | null;
};

export async function fetchMarketData(codes: string[]): Promise<MarketData> {
  const [entries, usdBrl] = await Promise.all([
    Promise.all(
      codes.map(async (code) => {
        const quote = await fetchPrice(yahooSymbol(code));
        return [code, quote] as const;
      }),
    ),
    fetchPrice("USDBRL=X"),
  ]);

  const quotes: Record<string, number> = {};
  const changes: Record<string, number> = {};
  for (const [code, quote] of entries) {
    quotes[code] = Math.round(quote.price * 100) / 100;
    if (quote.change != null) changes[code] = quote.change;
  }

  return {
    quotes,
    changes,
    usdBrlRate: Math.round(usdBrl.price * 10000) / 10000,
    usdBrlChange: usdBrl.change,
  };
}
