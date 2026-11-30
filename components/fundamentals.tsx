"use client";

import { useEffect, useMemo, useState } from "react";
import { AssetLogo } from "@/components/asset-logo";
import type { Fundamentals, FundamentalsPoint } from "@/lib/fundamentals";
import type { PortfolioNode } from "@/lib/portfolio";

type Result = { data?: Fundamentals; error?: string };

const PROFIT = "var(--accent)";
const LOSS = "var(--loss)";
const DEBT = "var(--debt)";
const GRID = "var(--line)";
const MUTED = "var(--muted)";

const compact = new Intl.NumberFormat("pt-BR", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

type Period = "annual" | "quarterly";

/** `2025-09-30` → `set/25` (quarterly) or `2025` (annual). */
function dateLabel(iso: string, period: Period = "quarterly") {
  return period === "annual"
    ? iso.slice(0, 4)
    : `${MONTHS[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;
}

function money(value: number | null, currency: Fundamentals["currency"]) {
  if (value == null) return "—";
  return `${currency === "BRL" ? "R$" : "US$"} ${compact.format(value)}`;
}

/**
 * Quoted single stocks and FIIs, largest position first. Cash balances (no quote)
 * and funds in ETF classes are skipped: they have no income statement.
 */
export function fundamentalAssets(nodes: PortfolioNode[]): PortfolioNode[] {
  return nodes
    .flatMap((node): PortfolioNode[] => {
      if (node.kind === "class") {
        return /etf/i.test(node.name) ? [] : fundamentalAssets(node.children);
      }
      return node.quote != null ? [node] : [];
    })
    .sort((a, b) => (b.valueBrl ?? 0) - (a.valueBrl ?? 0));
}

/** Lets other views link an asset to its Fundamentals page. */
export type FundamentalsLink = {
  /** Tickers that have a Fundamentals page. */
  tickers: ReadonlySet<string>;
  open: (ticker: string) => void;
};

export function FundamentalsView({
  nodes,
  selected,
  onSelect,
}: {
  nodes: PortfolioNode[];
  /** Ticker to show; the largest position when null. */
  selected: string | null;
  onSelect: (ticker: string) => void;
}) {
  const assets = useMemo(() => fundamentalAssets(nodes), [nodes]);
  const [period, setPeriod] = useState<Period>("quarterly");
  const [results, setResults] = useState<Record<string, Result>>({});

  const ticker =
    selected && assets.some((asset) => asset.name === selected)
      ? selected
      : (assets[0]?.name ?? null);
  const result = ticker ? results[ticker] : undefined;

  useEffect(() => {
    if (!ticker || results[ticker]) return;
    const controller = new AbortController();
    fetch(`/api/fundamentals?ticker=${encodeURIComponent(ticker)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json()) as Fundamentals & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Falha ao buscar fundamentos.");
        setResults((current) => ({ ...current, [ticker]: { data: body } }));
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        const error =
          caught instanceof Error ? caught.message : "Falha ao buscar fundamentos.";
        setResults((current) => ({ ...current, [ticker]: { error } }));
      });
    return () => controller.abort();
  }, [ticker, results]);

  return (
    <section className="min-w-0">
      <div className="flex flex-col gap-3 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-4">
          <h2 className="font-serif text-[23px] leading-none text-ink">
            Lucro líquido e dívida
          </h2>
          <p className="font-mono text-[10px] text-muted">
            10 ANOS · {period === "annual" ? "ANUAL" : "TRIMESTRAL"} · {result?.data?.currency ?? "—"} · FONTE: {result?.data?.source ?? "—"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
        <div
          role="radiogroup"
          aria-label="Periodicidade"
          className="inline-flex items-center rounded-full border border-accent p-1"
        >
          {(
            [
              { value: "annual", label: "Anual" },
              { value: "quarterly", label: "Trimestral" },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={period === option.value}
              onClick={() => setPeriod(option.value)}
              className={`inline-flex items-center rounded-full px-3 py-1 text-[12px] leading-none transition-colors ${
                period === option.value
                  ? "bg-accent text-accent-fg"
                  : "text-accent hover:bg-accent-soft"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-[12px] text-muted">
          Ativo
          <span className="relative inline-flex">
            {ticker ? (
              <AssetLogo
                code={ticker}
                size={18}
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2"
              />
            ) : null}
            <select
              value={ticker ?? ""}
              onChange={(event) => onSelect(event.target.value)}
              className="min-w-[8.5rem] cursor-pointer appearance-none rounded-full border border-accent bg-transparent py-1.5 pr-9 pl-9 text-[12px] leading-none text-accent transition-colors outline-none hover:bg-accent-soft focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              {assets.map((asset) => (
                <option key={asset.id} value={asset.name}>
                  {asset.name}
                </option>
              ))}
            </select>
            <svg
              viewBox="0 0 24 24"
              aria-hidden
              className="pointer-events-none absolute top-1/2 right-3.5 size-3.5 -translate-y-1/2 text-accent"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </span>
        </label>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 md:p-6">
        {!ticker ? (
          <Message>Nenhum ativo com cotação na carteira.</Message>
        ) : !result ? (
          <Message>Carregando {ticker}…</Message>
        ) : result.error || !result.data ? (
          <Message>
            {ticker}: {result.error ?? "Sem dados."}
          </Message>
        ) : (
          <>
            <p className="flex items-center gap-2.5 pb-3 text-[13px] text-ink">
              <AssetLogo code={result.data.ticker} size={26} />
              <span>
                <span className="font-semibold">{result.data.ticker}</span>
                <span className="text-muted"> · {result.data.name}</span>
              </span>
            </p>
            <Chart
              key={period}
              period={period}
              currency={result.data.currency}
              points={period === "annual" ? result.data.annual : result.data.points}
            />
            <Legend hasDebt={result.data.points.some((point) => point.debt != null)} />
          </>
        )}
      </div>
    </section>
  );
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex min-h-[20rem] items-center justify-center text-[13px] text-muted">
      {children}
    </p>
  );
}

function Legend({ hasDebt }: { hasDebt: boolean }) {
  return (
    <div className="flex flex-wrap justify-center gap-x-5 gap-y-1 pt-3 text-[12px] text-muted">
      <span className="flex items-center gap-2">
        <span className="size-2.5 rounded-full" style={{ backgroundColor: PROFIT }} />
        Lucro líquido (eixo esquerdo)
      </span>
      {hasDebt ? (
        <span className="flex items-center gap-2">
          <span className="h-0.5 w-4" style={{ backgroundColor: DEBT }} />
          Dívida total (eixo direito)
        </span>
      ) : (
        <span>Dívida indisponível para este ativo nos dados da fonte</span>
      )}
    </div>
  );
}

/** Smallest 1/2/5 × 10ⁿ step that is at least `raw`. */
function niceStep(raw: number) {
  if (!(raw > 0)) return 1;
  const exponent = Math.pow(10, Math.floor(Math.log10(raw)));
  const fraction = raw / exponent;
  const factor = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return factor * exponent;
}

const W = 1000;
const H = 400;
const PAD = { left: 64, right: 64, top: 12, bottom: 32 };

function Chart({
  points,
  period,
  currency,
}: {
  points: FundamentalsPoint[];
  period: Period;
  currency: Fundamentals["currency"];
}) {
  const hasDebt = points.some((point) => point.debt != null);
  const [hover, setHover] = useState<number | null>(null);

  const scale = useMemo(() => {
    const incomes = points.map((point) => point.netIncome ?? 0);
    const debts = points.map((point) => point.debt ?? 0);
    const incomeMax = Math.max(0, ...incomes);
    const incomeMin = Math.min(0, ...incomes);
    const step = niceStep((incomeMax - incomeMin) / 4);
    const above = Math.max(1, Math.ceil(incomeMax / step));
    const below = Math.ceil(-incomeMin / step);
    // Both axes share the zero line and gridlines: debt gets `above` steps of its own size.
    const debtStep = niceStep(Math.max(...debts, 0) / above);
    return { step, above, below, debtStep };
  }, [points]);

  const { step, above, below, debtStep } = scale;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const rows = above + below;
  const rowH = plotH / rows;
  const zeroY = PAD.top + above * rowH;
  const incomeY = (value: number) => zeroY - (value / step) * rowH;
  const debtY = (value: number) => zeroY - (value / debtStep) * rowH;

  const slot = plotW / points.length;
  const barW = Math.min(slot * 0.62, period === "annual" ? 44 : 18);
  const centerX = (index: number) => PAD.left + slot * (index + 0.5);

  const debtPath = points
    .map((point, index) =>
      point.debt == null
        ? null
        : `${index === 0 || points[index - 1].debt == null ? "M" : "L"}${centerX(index).toFixed(1)} ${debtY(point.debt).toFixed(1)}`,
    )
    .filter(Boolean)
    .join(" ");

  const ticks = Array.from({ length: rows + 1 }, (_, row) => above - row);
  const active = hover == null ? null : points[hover];
  const tooltipW = 170;
  const tooltipX =
    hover == null
      ? 0
      : centerX(hover) + tooltipW + 16 > W - PAD.right
        ? centerX(hover) - tooltipW - 12
        : centerX(hover) + 12;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Gráfico combinado de lucro líquido e dívida total"
      className="h-auto w-full"
      onMouseLeave={() => setHover(null)}
      onMouseMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const x = ((event.clientX - box.left) / box.width) * W - PAD.left;
        setHover(Math.min(points.length - 1, Math.max(0, Math.floor(x / slot))));
      }}
    >
      {ticks.map((tick) => {
        const y = zeroY - tick * rowH;
        return (
          <g key={tick}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y}
              y2={y}
              stroke={tick === 0 ? MUTED : GRID}
              strokeWidth={tick === 0 ? 1 : 0.75}
            />
            <text x={PAD.left - 8} y={y + 4} textAnchor="end" fontSize="11" fill={MUTED}>
              {compact.format(tick * step)}
            </text>
            {tick >= 0 && hasDebt ? (
              <text x={W - PAD.right + 8} y={y + 4} fontSize="11" fill={MUTED}>
                {compact.format(tick * debtStep)}
              </text>
            ) : null}
          </g>
        );
      })}

      {points.map((point, index) => {
        const showLabel = period === "annual" || (points.length - 1 - index) % 4 === 0;
        const value = point.netIncome;
        const y = value == null ? zeroY : incomeY(value);
        return (
          <g key={point.end}>
            {hover === index ? (
              <rect
                x={PAD.left + slot * index}
                y={PAD.top}
                width={slot}
                height={plotH}
                fill="var(--accent)"
                opacity={0.07}
              />
            ) : null}
            {value != null ? (
              <rect
                x={centerX(index) - barW / 2}
                y={Math.min(y, zeroY)}
                width={barW}
                height={Math.max(1, Math.abs(zeroY - y))}
                rx={2}
                fill={value >= 0 ? PROFIT : LOSS}
              />
            ) : null}
            {showLabel ? (
              <text
                x={centerX(index)}
                y={H - 10}
                textAnchor="middle"
                fontSize="11"
                fill={MUTED}
              >
                {dateLabel(point.end, period)}
              </text>
            ) : null}
          </g>
        );
      })}

      <path
        d={debtPath}
        fill="none"
        stroke={DEBT}
        strokeWidth={2.25}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {points.map((point, index) =>
        point.debt == null ? null : (
          <circle
            key={point.end}
            cx={centerX(index)}
            cy={debtY(point.debt)}
            r={hover === index ? 4.5 : 2.5}
            fill={DEBT}
          />
        ),
      )}

      {active && hover != null ? (
        <g pointerEvents="none">
          <rect
            x={tooltipX}
            y={PAD.top + 4}
            width={tooltipW}
            height={68}
            rx={8}
            fill="var(--tooltip-bg)"
          />
          <text x={tooltipX + 12} y={PAD.top + 24} fontSize="12" fontWeight="600" fill="var(--tooltip-fg)">
            {dateLabel(active.end, period)}
          </text>
          <text x={tooltipX + 12} y={PAD.top + 44} fontSize="12" fill="var(--tooltip-fg)">
            <tspan fill={active.netIncome != null && active.netIncome < 0 ? "#e6a595" : "#a9c9ae"}>
              Lucro:{" "}
            </tspan>
            {money(active.netIncome, currency)}
          </text>
          <text x={tooltipX + 12} y={PAD.top + 62} fontSize="12" fill="var(--tooltip-fg)">
            <tspan fill="#e6c27d">Dívida: </tspan>
            {money(active.debt, currency)}
          </text>
        </g>
      ) : null}
    </svg>
  );
}
