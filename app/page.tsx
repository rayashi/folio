import { Suspense } from "react";
import { AllocationDashboard } from "@/components/allocation-dashboard";
import { assetAllocation } from "@/app/config";
import { fetchMarketData, listedCodes, type MarketData } from "@/lib/quotes";

export default function Home() {
  return (
    <Suspense
      fallback={
        <AllocationDashboard
          allocation={assetAllocation}
          initialUsdBrlRate={null}
          initialUsdBrlChange={null}
          initialQuotes={{}}
          initialChanges={{}}
          pending
        />
      }
    >
      <QuotedAllocation />
    </Suspense>
  );
}

async function QuotedAllocation() {
  let market: MarketData | null = null;
  let error: string | null = null;
  try {
    market = await fetchMarketData(listedCodes(assetAllocation));
  } catch (caught) {
    error = caught instanceof Error ? caught.message : "Falha ao buscar cotações.";
  }

  return (
    <AllocationDashboard
      allocation={assetAllocation}
      initialUsdBrlRate={market?.usdBrlRate ?? null}
      initialUsdBrlChange={market?.usdBrlChange ?? null}
      initialQuotes={market?.quotes ?? {}}
      initialChanges={market?.changes ?? {}}
      initialError={error}
    />
  );
}
