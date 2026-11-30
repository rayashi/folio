import { cacheLife } from "next/cache";
import brData from "@/data/br-fundamentals.json";

/** Ten years of quarters and of fiscal years. */
export const QUARTERS = 40;
export const YEARS = 10;

export type FundamentalsPoint = {
  /** Fiscal quarter end, ISO date. */
  end: string;
  /** Net income for the period, in `currency`. Null when not reported. */
  netIncome: number | null;
  /** Total debt at the period end, in `currency`. Null when not reported. */
  debt: number | null;
};

export type Fundamentals = {
  ticker: string;
  name: string;
  currency: "USD" | "BRL";
  /** Where the figures come from: SEC EDGAR for US tickers, CVM for Brazilian ones. */
  source: "SEC" | "CVM";
  /** Last ten years, quarter by quarter. */
  points: FundamentalsPoint[];
  /** Last ten fiscal years; `end` is the fiscal year end. */
  annual: FundamentalsPoint[];
};

/** Brazilian tickers: four letters and a unit number, e.g. WEGE3, KNRI11. */
export const BR_TICKER = /^[A-Z]{4}\d{1,2}$/;

type BrEntry = {
  cnpj: string;
  name: string;
  kind: "stock" | "fii";
  currency: "BRL";
  quarterly: [string, number | null, number | null][];
  annual: [string, number | null, number | null][];
};

function brPoints(rows: BrEntry["quarterly"]): FundamentalsPoint[] {
  return rows.map(([end, netIncome, debt]) => ({ end, netIncome, debt }));
}

/** Pre-built from CVM open data by scripts/update-br-fundamentals.py. */
function getBrFundamentals(ticker: string): FundamentalsResult {
  // JSON cannot express the tuple shape, so the script's output is trusted via a cast.
  const entry = (brData.tickers as unknown as Record<string, BrEntry>)[ticker];
  if (!entry) {
    return {
      ok: false,
      error: "Sem dados da CVM para este ativo. Rode scripts/update-br-fundamentals.py se for novo.",
    };
  }
  return {
    ok: true,
    fundamentals: {
      ticker,
      name: entry.name,
      currency: "BRL",
      source: "CVM",
      points: brPoints(entry.quarterly),
      annual: brPoints(entry.annual),
    },
  };
}

export class FundamentalsError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type Fact = {
  start?: string;
  end: string;
  val: number;
  form: string;
  filed: string;
};

type CompanyFacts = {
  entityName?: string;
  facts?: { "us-gaap"?: Record<string, { units?: { USD?: Fact[] } }> };
};

const DAY = 86_400_000;

/** SEC asks automated clients to identify themselves. */
const HEADERS = {
  "User-Agent": process.env.SEC_USER_AGENT ?? "folio personal-portfolio-tracker",
  Accept: "application/json",
};

async function secJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: HEADERS, cache: "no-store" });
  if (response.status === 404) {
    throw new FundamentalsError("Sem dados na SEC para este ativo.", 404);
  }
  if (!response.ok) {
    throw new FundamentalsError(`SEC: HTTP ${response.status}`, 502);
  }
  return (await response.json()) as T;
}

async function tickerDirectory() {
  "use cache";
  cacheLife("days");
  const raw = await secJson<
    Record<string, { cik_str: number; ticker: string; title: string }>
  >("https://www.sec.gov/files/company_tickers.json");
  const byTicker: Record<string, { cik: number; title: string }> = {};
  for (const entry of Object.values(raw)) {
    byTicker[entry.ticker.toUpperCase()] = { cik: entry.cik_str, title: entry.title };
  }
  return byTicker;
}

function days(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / DAY;
}

/** Keep one fact per key: the most recently filed, or the first filed when `earliest`. */
function latestBy(facts: Fact[], key: (fact: Fact) => string, earliest = false) {
  const map = new Map<string, Fact>();
  for (const fact of facts) {
    if (!/^10-[KQ]/.test(fact.form)) continue;
    const current = map.get(key(fact));
    if (!current || (earliest ? fact.filed < current.filed : fact.filed > current.filed)) {
      map.set(key(fact), fact);
    }
  }
  return [...map.values()];
}

function factsOf(data: CompanyFacts, tag: string): Fact[] {
  return data.facts?.["us-gaap"]?.[tag]?.units?.USD ?? [];
}

/**
 * Net income keyed by period end: single quarters (Q4 derived from the annual
 * figure) and full fiscal years.
 */
function netIncome(data: CompanyFacts) {
  const result = new Map<string, number>();
  const years = new Map<string, number>();
  for (const tag of ["NetIncomeLoss", "ProfitLoss"]) {
    const facts = latestBy(
      factsOf(data, tag).filter((fact) => fact.start),
      (fact) => `${fact.start}|${fact.end}`,
    );
    if (facts.length === 0) continue;

    const span = (fact: Fact) => days(fact.start!, fact.end);
    const quarters = facts.filter((fact) => span(fact) >= 80 && span(fact) <= 100);
    const cumulative = facts.filter((fact) => span(fact) >= 250 && span(fact) <= 290);
    // 10-Qs of some companies also carry trailing-twelve-month figures; only 10-Ks are fiscal years.
    const annual = facts.filter(
      (fact) => span(fact) >= 350 && span(fact) <= 380 && fact.form.startsWith("10-K"),
    );

    const series = new Map<string, number>();
    for (const fact of quarters) series.set(fact.end, fact.val);

    for (const year of annual) {
      if (series.has(year.end)) continue;
      const nineMonths = cumulative.find(
        (fact) => Math.abs(days(fact.start!, year.start!)) <= 5,
      );
      if (nineMonths) {
        series.set(year.end, year.val - nineMonths.val);
        continue;
      }
      const inside = quarters.filter(
        (fact) => fact.start! >= year.start! && fact.end < year.end,
      );
      if (inside.length === 3) {
        series.set(
          year.end,
          year.val - inside.reduce((sum, fact) => sum + fact.val, 0),
        );
      }
    }

    // Companies tag net income differently over time; only fall back when empty.
    for (const [end, value] of series) result.set(end, value);
    for (const year of annual) years.set(year.end, year.val);
    if (result.size > 0) break;
  }
  return { quarterly: result, annual: years };
}

/** Balance sheet instants keyed by date, for one us-gaap tag (or a sum of tags). */
function instantSeries(data: CompanyFacts, tags: string[]): Map<string, number> {
  const parts = tags.map((tag) => {
    const facts = latestBy(
      factsOf(data, tag).filter((fact) => !fact.start),
      (fact) => fact.end,
      // Later filings sometimes reuse a tag for a sub-amount in their prior-year column.
      true,
    );
    return new Map(facts.map((fact) => [fact.end, fact.val]));
  });
  const [first, ...rest] = parts;
  const series = new Map<string, number>();
  for (const [end, value] of first) {
    series.set(end, value + rest.reduce((sum, part) => sum + (part.get(end) ?? 0), 0));
  }
  return series;
}

/** Debt is tagged differently per company: use whichever candidate covers most quarters. */
function totalDebt(data: CompanyFacts, ends: string[]): Map<string, number> {
  const candidates = [
    ["LongTermDebt"],
    ["DebtAndCapitalLeaseObligations"],
    ["LongTermDebtNoncurrent", "LongTermDebtCurrent"],
    ["LongTermDebtAndCapitalLeaseObligations", "LongTermDebtAndCapitalLeaseObligationsCurrent"],
    ["DebtInstrumentCarryingAmount"],
    ["SeniorNotes"],
    ["UnsecuredDebt"],
    ["NotesPayable"],
  ].map((tags) => instantSeries(data, tags));

  let best = new Map<string, number>();
  let bestCoverage = 0;
  for (const candidate of candidates) {
    const coverage = ends.filter((end) => nearest(candidate, end) != null).length;
    if (coverage > bestCoverage) {
      best = candidate;
      bestCoverage = coverage;
    }
  }
  return best;
}

/** Value at `end`, tolerating a few days of difference between filings. */
function nearest(series: Map<string, number>, end: string): number | null {
  const exact = series.get(end);
  if (exact != null) return exact;
  let found: number | null = null;
  let distance = 6;
  for (const [date, value] of series) {
    const gap = Math.abs(days(date, end));
    if (gap < distance) {
      distance = gap;
      found = value;
    }
  }
  return found;
}

/** Unavailable data is a cacheable result; only transient failures throw. */
export type FundamentalsResult =
  | { ok: true; fundamentals: Fundamentals }
  | { ok: false; error: string };

export async function getFundamentals(rawTicker: string): Promise<FundamentalsResult> {
  "use cache";
  cacheLife("days");

  const ticker = rawTicker.toUpperCase().replace(".", "-");
  if (BR_TICKER.test(ticker)) return getBrFundamentals(ticker);

  const entry = (await tickerDirectory())[ticker];
  if (!entry) {
    return {
      ok: false,
      error: "Sem balanço na SEC para este ativo (ETF ou fora dos EUA).",
    };
  }

  let data: CompanyFacts;
  try {
    data = await secJson<CompanyFacts>(
      `https://data.sec.gov/api/xbrl/companyfacts/CIK${String(entry.cik).padStart(10, "0")}.json`,
    );
  } catch (error) {
    if (error instanceof FundamentalsError && error.status === 404) {
      return { ok: false, error: error.message };
    }
    throw error;
  }

  const { quarterly: income, annual: yearly } = netIncome(data);
  const ends = [...income.keys()].sort().slice(-QUARTERS);
  if (ends.length === 0) {
    return { ok: false, error: "Sem lucro trimestral reportado para este ativo." };
  }
  const debt = totalDebt(data, ends);

  return {
    ok: true,
    fundamentals: {
      ticker,
      name: data.entityName ?? entry.title,
      currency: "USD",
      source: "SEC",
      points: ends.map((end) => ({
        end,
        netIncome: income.get(end) ?? null,
        debt: nearest(debt, end),
      })),
      annual: [...yearly.keys()]
        .sort()
        .slice(-YEARS)
        .map((end) => ({
          end,
          netIncome: yearly.get(end) ?? null,
          debt: nearest(debt, end),
        })),
    },
  };
}
