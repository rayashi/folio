"use client";

import { useEffect, useRef, useState } from "react";
import {
  formatInCurrency,
  formatPercent,
  formatQuantity,
  formatTarget,
  type MoneyCurrency,
} from "@/lib/format";
import { AssetLogo } from "@/components/asset-logo";
import type { FundamentalsLink } from "@/components/fundamentals";
import type { PortfolioNode } from "@/lib/portfolio";
import { isListedCode } from "@/lib/quotes";
import { layoutPortfolio, type MapCell } from "@/lib/treemap";

function pairLabel(cell: MapCell) {
  const current =
    cell.classShare == null ? "—" : formatPercent(cell.classShare);
  if (cell.targetPercentage == null) return current;
  return `${current} | ${formatTarget(cell.targetPercentage)}`;
}

function HeaderCell({
  cell,
  currency,
  usdBrlRate,
  showValues,
}: {
  cell: MapCell;
  currency: MoneyCurrency;
  usdBrlRate: number;
  showValues: boolean;
}) {
  const value =
    !showValues || cell.valueBrl == null
      ? null
      : formatInCurrency(cell.valueBrl, "BRL", currency, usdBrlRate);
  const showName = cell.pixelWidth >= 88 && cell.pixelHeight >= 18;
  const showValue = value != null && cell.pixelWidth >= 140 && cell.pixelHeight >= 18;
  const showShare = cell.pixelWidth >= (showValues ? 300 : 140) && cell.pixelHeight >= 20;
  return (
    <div
      className="absolute flex items-center justify-between gap-2 overflow-hidden px-2 whitespace-nowrap"
      style={{
        left: `${cell.x}%`,
        top: `${cell.y}%`,
        width: `${cell.w}%`,
        height: `${cell.h}%`,
        backgroundColor: cell.fill,
        backgroundImage:
          "linear-gradient(var(--header-tint), var(--header-tint))",
      }}
      title={`${cell.name}${value ? ` · ${value}` : ""} · ${pairLabel(cell)}`}
    >
      {showName ? (
        <span className="truncate font-sans text-[12px] font-semibold text-ink">
          {cell.name}
        </span>
      ) : null}
      {showValue || showShare ? (
        <span className="ml-auto flex shrink-0 items-center gap-3">
          {showValue ? (
            <span className="font-mono text-[11px] text-ink">{value}</span>
          ) : null}
          {showShare ? (
            <span className="font-mono text-[11px] text-soft">
              {pairLabel(cell)}
            </span>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

function AssetCell({
  cell,
  currency,
  usdBrlRate,
  showValues,
  fundamentals,
}: {
  cell: MapCell;
  currency: MoneyCurrency;
  usdBrlRate: number;
  showValues: boolean;
  fundamentals?: FundamentalsLink;
}) {
  const showTicker = cell.pixelWidth >= 56 && cell.pixelHeight >= 32;
  const showShare = cell.pixelWidth >= 140 && cell.pixelHeight >= 64;
  const showValue = showValues && cell.pixelWidth >= 120 && cell.pixelHeight >= 96;
  const showQuantity =
    showValues &&
    cell.quantity != null &&
    cell.pixelWidth >= 96 &&
    cell.pixelHeight >= 124;
  // Narrow tiles keep the room for the ticker itself.
  const showLogo =
    isListedCode(cell.name) && cell.pixelWidth >= 100 && cell.pixelHeight >= 48;
  const tickerSize = cell.pixelWidth >= 180 ? 25 : cell.pixelWidth >= 110 ? 16 : 12;

  const style = {
    left: `${cell.x}%`,
    top: `${cell.y}%`,
    width: `${cell.w}%`,
    height: `${cell.h}%`,
    backgroundColor: cell.fill,
  };
  const title = `${cell.name} · ${pairLabel(cell)}${showValues && cell.valueBrl != null ? ` · ${formatInCurrency(cell.valueBrl, "BRL", currency, usdBrlRate)}` : ""}`;
  const clickable = fundamentals?.tickers.has(cell.name) ?? false;

  const content = (
    <span className="flex h-full flex-col px-2.5 py-2 text-left">
      {showTicker ? (
        <span className="flex min-w-0 items-center gap-2">
          {showLogo ? (
            <AssetLogo code={cell.name} size={Math.round(tickerSize * 1.1)} />
          ) : null}
          <span
            className="truncate font-sans font-semibold leading-none text-ink"
            style={{ fontSize: tickerSize }}
          >
            {cell.name}
          </span>
        </span>
      ) : null}
      {showShare ? (
        <span className="mt-1.5 truncate font-mono text-[12px] text-soft">
          {pairLabel(cell)}
        </span>
      ) : null}
      {showValue ? (
        <span className="mt-auto truncate font-mono text-[13px] text-soft">
          {cell.valueBrl == null
            ? "—"
            : formatInCurrency(cell.valueBrl, "BRL", currency, usdBrlRate)}
        </span>
      ) : null}
      {showQuantity ? (
        <span className="mt-1 truncate font-mono text-[10px] text-muted">
          Qtd. {formatQuantity(cell.quantity ?? 0)}
        </span>
      ) : null}
    </span>
  );

  if (clickable) {
    return (
      <button
        type="button"
        onClick={() => fundamentals?.open(cell.name)}
        className="absolute block cursor-pointer overflow-hidden transition-[filter] hover:brightness-95 focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        style={style}
        title={`${title} · ver fundamentos`}
        aria-label={`${cell.name}: ver fundamentos`}
      >
        {content}
      </button>
    );
  }
  return (
    <div className="absolute overflow-hidden" style={style} title={title}>
      {content}
    </div>
  );
}

export function AllocationMap({
  nodes,
  currency,
  usdBrlRate,
  showValues,
  fundamentals,
}: {
  nodes: PortfolioNode[];
  currency: MoneyCurrency;
  usdBrlRate: number;
  showValues: boolean;
  fundamentals?: FundamentalsLink;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => setWidth(frame.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  // Narrow screens need more height so small classes still fit their labels.
  const ratio = width < 720 ? 2.6 : 0.92;
  const height = width === 0 ? 640 : Math.max(640, Math.round(width * ratio));
  const cells = width === 0 ? [] : layoutPortfolio(nodes, width, height);

  return (
    <div ref={frameRef} className="relative w-full bg-page" style={{ height }}>
      {cells.map((cell) =>
        cell.kind === "header" ? (
          <HeaderCell
            key={cell.key}
            cell={cell}
            currency={currency}
            usdBrlRate={usdBrlRate}
            showValues={showValues}
          />
        ) : (
          <AssetCell
            key={cell.key}
            cell={cell}
            currency={currency}
            usdBrlRate={usdBrlRate}
            showValues={showValues}
            fundamentals={fundamentals}
          />
        ),
      )}
    </div>
  );
}
