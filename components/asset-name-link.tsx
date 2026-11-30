"use client";

import type { FundamentalsLink } from "@/components/fundamentals";

/**
 * An asset's ticker. When the asset has fundamentals it becomes a button that
 * opens them, otherwise it is plain text. `className` sets size and color.
 */
export function AssetNameLink({
  name,
  fundamentals,
  className = "text-[12px] text-ink",
}: {
  name: string;
  fundamentals?: FundamentalsLink;
  className?: string;
}) {
  if (!fundamentals?.tickers.has(name)) {
    return <span className={`truncate font-normal ${className}`}>{name}</span>;
  }
  return (
    <button
      type="button"
      onClick={() => fundamentals.open(name)}
      title="Ver fundamentos"
      aria-label={`${name}: ver fundamentos`}
      className={`min-w-0 cursor-pointer truncate rounded-sm text-left font-normal underline decoration-muted decoration-dotted underline-offset-2 transition-colors hover:text-accent hover:decoration-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${className}`}
    >
      {name}
    </button>
  );
}
