import { cacheLife } from "next/cache";

/** Look-back horizons, in years, shown next to the daily change. */
export const HORIZONS = [1, 5, 10, 15] as const;

export type Horizon = (typeof HORIZONS)[number];

/** Price at the close `N` years ago, in the asset's own currency. */
export type PastPrices = Record<`y${Horizon}`, number | null>;

const DAY = 86_400;
/** A bar older than this before the target date means the data has a gap. */
const MAX_GAP_DAYS = 14;

type Bars = { timestamps: number[]; closes: number[] };

async function fetchDailyBars(symbol: string, fromYears: number): Promise<Bars> {
  const now = Math.floor(Date.now() / 1000);
  // A little over the horizon so the bar just before the target date exists.
  const from = now - Math.ceil((fromYears * 365.25 + 30) * DAY);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&period1=${from}&period2=${now}`;
  const response = await fetch(url, { headers: { "User-Agent": "folio" } });
  if (!response.ok) throw new Error(`${symbol}: HTTP ${response.status}`);
  const payload = (await response.json()) as {
    chart?: {
      result?: Array<{
        timestamp?: number[];
        indicators?: { quote?: Array<{ close?: Array<number | null> }> };
      }>;
    };
  };
  const result = payload.chart?.result?.[0];
  const stamps = result?.timestamp ?? [];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const bars: Bars = { timestamps: [], closes: [] };
  stamps.forEach((stamp, index) => {
    const close = closes[index];
    if (typeof close === "number" && close > 0) {
      bars.timestamps.push(stamp);
      bars.closes.push(close);
    }
  });
  if (bars.timestamps.length === 0) throw new Error(`${symbol}: sem histórico`);
  return bars;
}

/** Index of the last bar on or before `years` ago, or -1 when none fits. */
function baselineIndex(bars: Bars, years: number): number {
  const target = new Date();
  target.setUTCFullYear(target.getUTCFullYear() - years);
  const targetSeconds = Math.floor(target.getTime() / 1000) + DAY; // whole day
  let found = -1;
  for (let index = 0; index < bars.timestamps.length; index += 1) {
    if (bars.timestamps[index] > targetSeconds) break;
    found = index;
  }
  if (found < 0) return -1;
  if (targetSeconds - bars.timestamps[found] > MAX_GAP_DAYS * DAY) return -1;
  return found;
}

/** Last close on or before `years` ago, or null when the asset is younger. */
function closeAt(bars: Bars, years: number): number | null {
  const index = baselineIndex(bars, years);
  return index < 0 ? null : bars.closes[index];
}

/**
 * Past closes for one Yahoo symbol. Cached for days: history does not change,
 * and the live price is compared against it in the browser. Throws on network
 * failure so a transient error is never cached.
 */
export async function getPastPrices(symbol: string): Promise<PastPrices> {
  "use cache";
  cacheLife("days");

  const bars = await fetchDailyBars(symbol, Math.max(...HORIZONS));
  return {
    y1: closeAt(bars, 1),
    y5: closeAt(bars, 5),
    y10: closeAt(bars, 10),
    y15: closeAt(bars, 15),
  };
}

/** Chart ranges: the current session, or a number of years back. */
export type SeriesRange = "1d" | Horizon;

export type PriceSeries = {
  /** `[unix seconds, price]`, oldest first. */
  points: Array<[number, number]>;
  /** Reference the change is measured from: previous close, or period start. */
  baseline: number;
};

const MAX_POINTS = 260;

function downsample<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const step = Math.ceil(items.length / max);
  const picked = items.filter((_, index) => index % step === 0);
  const last = items[items.length - 1];
  if (picked[picked.length - 1] !== last) picked.push(last);
  return picked;
}

/** Daily closes from `years` ago to today, for the hover chart. */
export async function getHistorySeries(
  symbol: string,
  years: Horizon,
): Promise<PriceSeries> {
  "use cache";
  cacheLife("days");

  const bars = await fetchDailyBars(symbol, years);
  // Start at the bar the percentage change is measured from, so the chart and
  // the number in the table agree. Young assets start at their first bar.
  const start = Math.max(baselineIndex(bars, years), 0);
  const points = bars.timestamps
    .slice(start)
    .map((stamp, index): [number, number] => [stamp, bars.closes[start + index]]);
  return { points: downsample(points, MAX_POINTS), baseline: points[0][1] };
}

/** Five-minute bars of the latest session, measured from the previous close. */
export async function getIntradaySeries(symbol: string): Promise<PriceSeries> {
  "use cache";
  cacheLife("minutes");

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=5m&range=1d`;
  const response = await fetch(url, { headers: { "User-Agent": "folio" } });
  if (!response.ok) throw new Error(`${symbol}: HTTP ${response.status}`);
  const payload = (await response.json()) as {
    chart?: {
      result?: Array<{
        meta?: { chartPreviousClose?: number };
        timestamp?: number[];
        indicators?: { quote?: Array<{ close?: Array<number | null> }> };
      }>;
    };
  };
  const result = payload.chart?.result?.[0];
  const stamps = result?.timestamp ?? [];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const points: Array<[number, number]> = [];
  stamps.forEach((stamp, index) => {
    const close = closes[index];
    if (typeof close === "number" && close > 0) points.push([stamp, close]);
  });
  if (points.length === 0) throw new Error(`${symbol}: sem dados do dia`);
  const previous = result?.meta?.chartPreviousClose;
  return {
    points,
    baseline: typeof previous === "number" && previous > 0 ? previous : points[0][1],
  };
}
