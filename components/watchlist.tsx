"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AssetLogo } from "@/components/asset-logo";
import { AssetNameLink } from "@/components/asset-name-link";
import type { FundamentalsLink } from "@/components/fundamentals";
import { formatAmount, formatPercent, formatRate } from "@/lib/format";
import { PricePopover, type PreviewTarget } from "@/components/price-popover";
import type { PastPrices, SeriesRange } from "@/lib/performance";
import type { PortfolioNode } from "@/lib/portfolio";

type Section = {
  title: string;
  rows: PortfolioNode[];
};

const UP = "var(--up)";
const DOWN = "var(--down)";

/** Quoted assets grouped by the class that holds them, in config order. */
function sectionsOf(nodes: PortfolioNode[], trail: string[] = []): Section[] {
  return nodes.flatMap((node) => {
    if (node.kind === "asset") return [];
    const path = [...trail, node.name];
    const rows = node.children.filter(
      (child) => child.kind === "asset" && child.quote != null,
    );
    const nested = sectionsOf(
      node.children.filter((child) => child.kind === "class"),
      path,
    );
    const title = path.slice(1).join(" › ") || node.name;
    return rows.length > 0 ? [{ title, rows }, ...nested] : nested;
  });
}

function changeColor(change: number | null) {
  if (change == null || change === 0) return "var(--muted)";
  return change > 0 ? UP : DOWN;
}

// Symbol, last, day change, then the look-back changes. The 5/10/15 year
// columns drop out on narrow screens.
const ROW =
  "grid items-center gap-2.5 px-4 grid-cols-[minmax(0,1fr)_4.75rem_4rem_4.5rem] sm:grid-cols-[minmax(0,1fr)_5.5rem_4.25rem_repeat(4,4.5rem)]";

const HORIZON_COLUMNS = [
  { key: "y1", label: "1Y", range: 1, hideOnNarrow: false },
  { key: "y5", label: "5Y", range: 5, hideOnNarrow: true },
  { key: "y10", label: "10Y", range: 10, hideOnNarrow: true },
  { key: "y15", label: "15Y", range: 15, hideOnNarrow: true },
] as const;

type Preview = {
  show: (target: PreviewTarget) => void;
  hide: () => void;
};

// Cells deep in the rows open the shared chart popover through this context.
const PreviewContext = createContext<Preview | null>(null);

/** Past closes by asset code (plus USDBRL), or null while they load. */
export type PastPricesByCode = Record<string, PastPrices> | null;

/**
 * Loads the 1/5/10/15 year reference prices the first time `enabled` turns
 * true, and keeps them for the rest of the session. A failed load is retried
 * the next time the Watchlist is opened.
 */
export function usePastPrices(enabled: boolean) {
  const [prices, setPrices] = useState<PastPricesByCode>(null);
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (!enabled || started.current) return;
    started.current = true;
    fetch("/api/performance")
      .then(async (response) => {
        const body = (await response.json()) as {
          prices?: Record<string, PastPrices>;
        };
        if (!response.ok || !body.prices) throw new Error("performance");
        setFailed(false);
        setPrices(body.prices);
      })
      .catch(() => {
        started.current = false;
        setFailed(true);
      });
  }, [enabled]);

  return { prices, loading: prices == null && !failed };
}

function formatPerformance(value: number) {
  return Math.abs(value) >= 1000
    ? `${Math.round(value).toLocaleString("pt-BR")}%`
    : formatPercent(value);
}

function ChangeCell({
  change,
  loading = false,
  className = "",
  chart,
}: {
  change: number | null;
  loading?: boolean;
  className?: string;
  /** Asset and range to chart while the cell is hovered or focused. */
  chart?: { code: string; range: SeriesRange };
}) {
  const preview = useContext(PreviewContext);
  const interactive = chart != null && change != null && preview != null;

  function show(element: HTMLElement) {
    if (!interactive) return;
    preview.show({
      code: chart.code,
      range: chart.range,
      change,
      rect: element.getBoundingClientRect(),
    });
  }

  return (
    <span
      className={`text-right font-mono text-[12px] tabular-nums ${
        interactive
          ? "cursor-default underline-offset-2 hover:underline hover:decoration-dotted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          : ""
      } ${className}`}
      style={{ color: changeColor(change) }}
      tabIndex={interactive ? 0 : undefined}
      onMouseEnter={interactive ? (event) => show(event.currentTarget) : undefined}
      onFocus={interactive ? (event) => show(event.currentTarget) : undefined}
      onMouseLeave={interactive ? preview.hide : undefined}
      onBlur={interactive ? preview.hide : undefined}
    >
      {change != null ? formatPerformance(change) : loading ? "…" : "—"}
    </span>
  );
}

/** Change from a past close to the live price, in percent. */
function changeSince(price: number | null, past: number | null | undefined) {
  if (price == null || price <= 0 || past == null || past <= 0) return null;
  return Math.round((price / past - 1) * 10000) / 100;
}

function HorizonCells({
  code,
  price,
  past,
  loading,
}: {
  code: string;
  price: number | null;
  past: PastPrices | undefined;
  loading: boolean;
}) {
  return HORIZON_COLUMNS.map((column) => (
    <ChangeCell
      key={column.key}
      change={changeSince(price, past?.[column.key])}
      loading={loading}
      chart={{ code, range: column.range }}
      className={column.hideOnNarrow ? "hidden sm:block" : ""}
    />
  ));
}

function UsdBrlRow({
  rate,
  change,
  past,
  loading,
}: {
  rate: number;
  change: number | null;
  past: PastPrices | undefined;
  loading: boolean;
}) {
  return (
    <div className={`${ROW} h-10 border-b-2 border-line-strong`}>
      <span className="flex min-w-0 items-center gap-2">
        <span aria-hidden className="relative flex h-5 w-7 shrink-0 items-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- local SVG flag marks */}
          <img src="/flags/us.svg" alt="" className="absolute left-0 size-4 rounded-full object-cover" />
          {/* eslint-disable-next-line @next/next/no-img-element -- local SVG flag marks */}
          <img src="/flags/br.svg" alt="" className="absolute left-2.5 size-4 rounded-full object-cover ring-1 ring-surface" />
        </span>
        <span className="truncate text-[13px] font-medium text-fg">USDBRL</span>
      </span>
      <span className="text-right font-mono text-[13px] tabular-nums text-fg">
        {rate > 0 ? formatRate(rate) : "—"}
      </span>
      <ChangeCell
        change={rate > 0 ? change : null}
        chart={{ code: "USDBRL", range: "1d" }}
      />
      <HorizonCells code="USDBRL" price={rate} past={past} loading={loading} />
    </div>
  );
}

function Panel({
  title,
  currency,
  sections,
  changes,
  pinned,
  fundamentals,
  past,
  loadingPast,
}: {
  title: string;
  currency: string;
  sections: Section[];
  changes: Record<string, number>;
  pinned?: ReactNode;
  fundamentals?: FundamentalsLink;
  past: PastPricesByCode;
  loadingPast: boolean;
}) {
  const count = sections.reduce((total, section) => total + section.rows.length, 0);
  return (
    <section
      aria-label={title}
      className="flex min-h-[30rem] flex-col rounded-xl border border-line bg-surface text-fg"
    >
      <header className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="text-[14px] font-semibold text-fg">{title}</h2>
        <p className="font-mono text-[10px] text-muted">
          {count} ativos · {currency}
        </p>
      </header>
      <div className="flex-1">
        <div
          className={`${ROW} h-9 border-b border-line bg-surface text-[11px] text-muted`}
        >
          <span>Symbol</span>
          <span className="text-right">Last</span>
          <span className="text-right">1D</span>
          {HORIZON_COLUMNS.map((column) => (
            <span
              key={column.key}
              className={`text-right ${column.hideOnNarrow ? "hidden sm:block" : ""}`}
            >
              {column.label}
            </span>
          ))}
        </div>
        {pinned}
        {sections.length === 0 ? (
          <p className="px-4 py-6 text-[12px] text-muted">
            Nenhum ativo com cotação.
          </p>
        ) : null}
        {sections.map((section) => (
          <div key={section.title}>
            <p className="px-4 pt-4 pb-1 text-[10px] font-semibold tracking-[0.08em] text-muted uppercase">
              {section.title}
            </p>
            {section.rows.map((row) => (
              <div
                key={row.id}
                className={`${ROW} h-10 transition-colors hover:bg-surface-hover`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <AssetLogo code={row.name} size={20} />
                  <AssetNameLink
                    name={row.name}
                    fundamentals={fundamentals}
                    className="text-[13px] text-fg"
                  />
                </span>
                <span className="text-right font-mono text-[13px] tabular-nums text-fg">
                  {row.quote == null ? "—" : formatAmount(row.quote)}
                </span>
                <ChangeCell
                  change={changes[row.name] ?? null}
                  chart={{ code: row.name, range: "1d" }}
                />
                <HorizonCells
                  code={row.name}
                  price={row.quote}
                  past={past?.[row.name]}
                  loading={loadingPast}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

export function Watchlist({
  nodes,
  changes,
  usdBrlRate,
  usdBrlChange,
  fundamentals,
  past,
  loadingPast,
}: {
  nodes: PortfolioNode[];
  changes: Record<string, number>;
  usdBrlRate: number;
  usdBrlChange: number | null;
  fundamentals?: FundamentalsLink;
  past: PastPricesByCode;
  loadingPast: boolean;
}) {
  const international = nodes.filter((node) => node.name === "Internacional");
  const national = nodes.filter((node) => node.name !== "Internacional");
  const [target, setTarget] = useState<PreviewTarget | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const hide = useCallback(() => {
    clearTimeout(timer.current);
    setTarget(null);
  }, []);
  // A short delay keeps the popover from flickering as the pointer crosses cells.
  const show = useCallback((next: PreviewTarget) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setTarget(next), 140);
  }, []);
  const preview = useMemo(() => ({ show, hide }), [show, hide]);

  // The popover is positioned in viewport coordinates, so scrolling closes it.
  useEffect(() => {
    if (!target) return;
    window.addEventListener("scroll", hide, { passive: true });
    return () => window.removeEventListener("scroll", hide);
  }, [target, hide]);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <PreviewContext.Provider value={preview}>
      <div className="grid gap-4 min-[1400px]:grid-cols-2">
        <Panel
          title="Internacional"
          currency="USD"
          sections={sectionsOf(international)}
          changes={changes}
          pinned={
            <UsdBrlRow
              rate={usdBrlRate}
              change={usdBrlChange}
              past={past?.USDBRL}
              loading={loadingPast}
            />
          }
          fundamentals={fundamentals}
          past={past}
          loadingPast={loadingPast}
        />
        <Panel
          title="Nacional"
          currency="BRL"
          sections={sectionsOf(national)}
          changes={changes}
          fundamentals={fundamentals}
          past={past}
          loadingPast={loadingPast}
        />
      </div>
        <PricePopover target={target} />
    </PreviewContext.Provider>
  );
}
