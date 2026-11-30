"use client";

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { formatAmount, formatPercent } from "@/lib/format";
import type { PriceSeries, SeriesRange } from "@/lib/performance";

export type PreviewTarget = {
  code: string;
  range: SeriesRange;
  /** Change over the range, in percent, as shown in the table. */
  change: number | null;
  /** Viewport box of the cell that was hovered. */
  rect: DOMRect;
};

type Entry = { series: PriceSeries | null; at: number };

const WIDTH = 336;
const GAP = 8;
const CHART_HEIGHT = 132;
const FAILED_RETRY_MS = 10_000;
const INTRADAY_REFRESH_MS = 60_000;

export const RANGE_LABEL: Record<SeriesRange, string> = {
  "1d": "1D",
  1: "1Y",
  5: "5Y",
  10: "10Y",
  15: "15Y",
};

function keyOf(target: PreviewTarget) {
  return `${target.code}:${target.range}`;
}

function isFresh(entry: Entry | undefined, range: SeriesRange) {
  if (!entry) return false;
  const age = Date.now() - entry.at;
  if (entry.series == null) return age < FAILED_RETRY_MS;
  return range === "1d" ? age < INTRADAY_REFRESH_MS : true;
}

function stamp(seconds: number, range: SeriesRange) {
  const date = new Date(seconds * 1000);
  return range === "1d"
    ? date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("pt-BR", { month: "2-digit", year: "numeric" });
}

function Chart({
  series,
  range,
}: {
  series: PriceSeries;
  range: SeriesRange;
}) {
  const gradientId = useId();
  const W = WIDTH - 24;
  const H = CHART_HEIGHT;
  const pad = { top: 8, right: 52, bottom: 20, left: 4 };
  const { points, baseline } = series;

  const prices = points.map(([, price]) => price);
  const lo = Math.min(...prices, baseline);
  const hi = Math.max(...prices, baseline);
  const margin = (hi - lo || hi * 0.01) * 0.08;
  const min = lo - margin;
  const max = hi + margin;

  const t0 = points[0][0];
  const t1 = points[points.length - 1][0];
  const x = (t: number) =>
    pad.left + ((t - t0) / (t1 - t0 || 1)) * (W - pad.left - pad.right);
  const y = (price: number) =>
    pad.top + (1 - (price - min) / (max - min)) * (H - pad.top - pad.bottom);

  const last = prices[prices.length - 1];
  const color = last >= baseline ? "var(--up)" : "var(--down)";
  const line = points
    .map(([t, price], index) => `${index === 0 ? "M" : "L"}${x(t).toFixed(1)} ${y(price).toFixed(1)}`)
    .join(" ");
  const area = `${line} L${x(t1).toFixed(1)} ${H - pad.bottom} L${x(t0).toFixed(1)} ${H - pad.bottom} Z`;
  const labelX = W - pad.right + 6;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      role="img"
      aria-label="Gráfico de preço"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: color, stopOpacity: 0.28 }} />
          <stop offset="100%" style={{ stopColor: color, stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <line
        x1={pad.left}
        x2={W - pad.right}
        y1={y(baseline)}
        y2={y(baseline)}
        stroke="var(--line-strong)"
        strokeDasharray="3 3"
      />
      <path d={area} fill={`url(#${gradientId})`} />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={x(t1)} cy={y(last)} r={2.6} fill={color} />
      <g fontSize="10" fill="var(--muted)" fontFamily="var(--font-plex), monospace">
        <text x={labelX} y={y(hi) + 3}>{formatAmount(hi)}</text>
        <text x={labelX} y={y(lo) + 3}>{formatAmount(lo)}</text>
        <text x={pad.left} y={H - 5}>{stamp(t0, range)}</text>
        <text x={W - pad.right} y={H - 5} textAnchor="end">{stamp(t1, range)}</text>
      </g>
    </svg>
  );
}

/**
 * Floating price chart for the cell under the pointer. Shown above or below
 * the cell depending on the room, and never takes pointer events itself.
 */
export function PricePopover({ target }: { target: PreviewTarget | null }) {
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const key = target ? keyOf(target) : null;
  const code = target?.code;
  const range = target?.range;

  useEffect(() => {
    if (!key || !code || range == null) return;
    if (isFresh(entries[key], range)) return;
    const controller = new AbortController();
    fetch(`/api/price-history?code=${encodeURIComponent(code)}&range=${range}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json()) as PriceSeries & { error?: string };
        if (!response.ok || !body.points?.length) throw new Error("series");
        setEntries((current) => ({ ...current, [key]: { series: body, at: Date.now() } }));
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setEntries((current) => ({ ...current, [key]: { series: null, at: Date.now() } }));
      });
    return () => controller.abort();
    // `entries` is read only to skip a fetch; reacting to it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, code, range]);

  if (!target || !key || typeof document === "undefined") return null;

  const entry = entries[key];
  const series = entry?.series ?? null;
  const below = window.innerHeight - target.rect.bottom > CHART_HEIGHT + 110;
  const left = Math.min(
    Math.max(GAP, target.rect.left + target.rect.width / 2 - WIDTH / 2),
    window.innerWidth - WIDTH - GAP,
  );
  const style = below
    ? { left, top: target.rect.bottom + GAP }
    : { left, bottom: window.innerHeight - target.rect.top + GAP };
  const change = target.change;

  return createPortal(
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 rounded-xl border border-line bg-surface p-3 text-fg shadow-[0_12px_32px_rgba(0,0,0,0.28)]"
      style={{ ...style, width: WIDTH }}
    >
      <div className="flex items-baseline justify-between gap-3 pb-2">
        <p className="text-[13px] font-semibold">
          {target.code}
          <span className="font-normal text-muted"> · {RANGE_LABEL[target.range]}</span>
        </p>
        {change != null ? (
          <p
            className="font-mono text-[12px] tabular-nums"
            style={{ color: change >= 0 ? "var(--up)" : "var(--down)" }}
          >
            {formatPercent(change)}
          </p>
        ) : null}
      </div>
      <div
        className="flex items-center justify-center"
        style={{ height: CHART_HEIGHT }}
      >
        {series ? (
          <Chart series={series} range={target.range} />
        ) : (
          <p className="text-[12px] text-muted">
            {entry ? "Sem dados para este período." : "Carregando…"}
          </p>
        )}
      </div>
      {series ? (
        <p className="pt-1.5 font-mono text-[10px] text-muted">
          {target.range === "1d" ? "vs. fechamento anterior" : "preço, sem proventos"}
          {" · "}
          {formatAmount(series.baseline)} → {formatAmount(series.points[series.points.length - 1][1])}
        </p>
      ) : null}
    </div>,
    document.body,
  );
}
