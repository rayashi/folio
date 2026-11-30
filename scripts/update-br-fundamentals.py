#!/usr/bin/env python3
"""Build data/br-fundamentals.json from CVM open data (dados.cvm.gov.br).

Covers the Brazilian tickers found in app/config.ts:
- Listed companies (ações): quarterly and annual net income, and total debt
  from the balance sheet (ITR for Q1-Q3, DFP for the year end).
- Real estate funds (FII): quarterly net income from the quarterly reports.
  The CVM report for funds has no debt field, so FII debt is left empty.

Downloads are cached in .cache/cvm (git-ignored). Run after each quarterly
filing season:

    python3 scripts/update-br-fundamentals.py
"""

from __future__ import annotations

import csv
import datetime as dt
import io
import json
import pathlib
import re
import sys
import urllib.error
import urllib.request
import zipfile
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache" / "cvm"
OUT = ROOT / "data" / "br-fundamentals.json"
CONFIG = ROOT / "app" / "config.ts"
BASE = "https://dados.cvm.gov.br/dados"

FIRST_YEAR = 2016
LAST_YEAR = 2026
QUARTERS = 40
YEARS = 10

TICKER_RE = re.compile(r"^[A-Z]{4}\d{1,2}$")
NET_INCOME_RE = re.compile(r"^Lucro.*(Per[ií]odo|Consolidado)", re.IGNORECASE)
NET_INCOME_EXCLUDE_RE = re.compile(r"Opera[çc][õo]es|A[çc][ãa]o|antes", re.IGNORECASE)
# Current and non-current "Empréstimos e Financiamentos". Banks use the same codes
# for interbank and deposit lines, so the name must also describe a loan.
DEBT_CODES = ("2.01.04", "2.02.01")
DEBT_NAME_RE = re.compile(r"Empr[ée]stim|Financiament|Deb[êe]nt", re.IGNORECASE)
# Tickers whose ISIN code does not spell the ticker, matched by CVM fund CNPJ.
FII_OVERRIDES = {"BRCO11": "20748515000181"}  # BRESCO LOGÍSTICA FII


def log(message: str) -> None:
    print(message, file=sys.stderr)


def fetch(url: str) -> pathlib.Path | None:
    """Return the cached copy of `url`, downloading it on first use."""
    path = CACHE / url.removeprefix(BASE + "/")
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        return path
    log(f"download {url}")
    try:
        with urllib.request.urlopen(url, timeout=120) as response:
            path.write_bytes(response.read())
    except urllib.error.HTTPError as error:
        log(f"  skipped ({error.code})")
        return None
    return path


def rows_in_zip(path: pathlib.Path, member_suffix: str):
    """Yield dict rows from the CSV inside a CVM zip whose name ends with `member_suffix`."""
    with zipfile.ZipFile(path) as archive:
        name = next(n for n in archive.namelist() if n.endswith(member_suffix))
        with archive.open(name) as raw:
            text = io.TextIOWrapper(raw, encoding="latin1", newline="")
            yield from csv.DictReader(text, delimiter=";")


def digits(cnpj: str) -> str:
    return re.sub(r"\D", "", cnpj)


def fund_cnpj(row: dict) -> str:
    """CVM renamed the fund CNPJ column over the years."""
    return digits(row.get("CNPJ_Fundo_Classe") or row.get("CNPJ_Fundo") or "")


def to_date(text: str) -> dt.date:
    return dt.date.fromisoformat(text)


def days(start: dt.date, end: dt.date) -> int:
    return (end - start).days


def scale(row: dict) -> float:
    return 1000.0 if row.get("ESCALA_MOEDA", "").upper() == "MIL" else 1.0


def latest_year_with(template: str, years: range) -> int:
    """First year in `years` (newest first) whose file exists."""
    for year in years:
        if fetch(template.format(year=year)) is not None:
            return year
    raise SystemExit(f"no data for {template}")


def config_tickers() -> list[str]:
    text = CONFIG.read_text(encoding="utf-8")
    codes = re.findall(r'code:\s*"([^"]+)"', text)
    return sorted({code for code in codes if TICKER_RE.match(code)})


# --- Listed companies -------------------------------------------------------

def stock_directory(fca_year: int) -> dict[str, dict]:
    """Ticker -> {cnpj, name}, from the CVM list of securities per company."""
    path = fetch(f"{BASE}/CIA_ABERTA/DOC/FCA/DADOS/fca_cia_aberta_{fca_year}.zip")
    directory: dict[str, dict] = {}
    for row in rows_in_zip(path, "fca_cia_aberta_valor_mobiliario_%d.csv" % fca_year):
        ticker = (row.get("Codigo_Negociacao") or "").strip()
        if TICKER_RE.match(ticker) and row.get("Mercado", "").strip() == "Bolsa":
            directory.setdefault(
                ticker,
                {"cnpj": digits(row["CNPJ_Companhia"]), "name": row["Nome_Empresarial"].strip()},
            )
    return directory


def income_rows(path: pathlib.Path, member: str, cnpj: str):
    """Yield (start, end, value, version, statement) for net income rows of one company."""
    for row in rows_in_zip(path, member):
        if digits(row["CNPJ_CIA"]) != cnpj or row["ORDEM_EXERC"] != "ÚLTIMO":
            continue
        if not re.match(r"^3\.\d+$", row["CD_CONTA"]):
            continue
        if not NET_INCOME_RE.match(row["DS_CONTA"]) or NET_INCOME_EXCLUDE_RE.search(row["DS_CONTA"]):
            continue
        yield row


def company_statements(year: int, cnpj: str) -> dict:
    """Net income flows and balance sheet debt for one company, for a given year."""
    result = {"flows": {}, "debt": {}}
    for kind, prefix in (("itr", "itr_cia_aberta"), ("dfp", "dfp_cia_aberta")):
        base = f"{BASE}/CIA_ABERTA/DOC/{kind.upper()}/DADOS/{prefix}_{year}.zip"
        path = fetch(base)
        if path is None:
            continue
        for consolidation in ("con", "ind"):
            member = f"DRE_{consolidation}_{year}.csv"
            candidates: dict[tuple[dt.date, dt.date], tuple[int, float, int]] = {}
            for row in income_rows(path, member, cnpj):
                if not row["DT_INI_EXERC"] or not row["DT_FIM_EXERC"]:
                    continue
                key = (to_date(row["DT_INI_EXERC"]), to_date(row["DT_FIM_EXERC"]))
                index = int(row["CD_CONTA"].split(".")[1])
                value = float(row["VL_CONTA"]) * scale(row)
                version = int(row["VERSAO"])
                # The total is the last top-level "Lucro" line of the statement.
                current = candidates.get(key)
                if current is None or (index, version) > (current[0], current[2]):
                    candidates[key] = (index, value, version)
            if candidates:
                for key, (_, value, version) in candidates.items():
                    flow = result["flows"].get(key)
                    if flow is None or version > flow[1]:
                        result["flows"][key] = (value, version)
                break

        for consolidation in ("con", "ind"):
            member = f"BPP_{consolidation}_{year}.csv"
            balances: dict[dt.date, dict[str, float]] = defaultdict(dict)
            for row in rows_in_zip(path, member):
                if digits(row["CNPJ_CIA"]) != cnpj or row["ORDEM_EXERC"] != "ÚLTIMO":
                    continue
                if row["CD_CONTA"] not in DEBT_CODES or not DEBT_NAME_RE.search(row["DS_CONTA"]):
                    continue
                balances[to_date(row["DT_REFER"])][row["CD_CONTA"]] = float(row["VL_CONTA"]) * scale(row)
            if balances:
                for date, codes in balances.items():
                    result["debt"][date] = sum(codes.values())
                break
    return result


def build_stock(cnpj: str, name: str) -> dict:
    flows: dict[tuple[dt.date, dt.date], float] = {}
    debt: dict[dt.date, float] = {}
    for year in range(FIRST_YEAR, LAST_YEAR + 1):
        statements = company_statements(year, cnpj)
        for key, (value, version) in statements["flows"].items():
            flows.setdefault(key, value)
        debt.update(statements["debt"])

    # Quarters: 80-100 day spans. Annual: 350-380 day spans from the DFP.
    quarterly = {end: value for (start, end), value in flows.items() if 80 <= days(start, end) <= 100}
    annual = {end: value for (start, end), value in flows.items() if 350 <= days(start, end) <= 380}
    # Q4 = fiscal year minus the nine-month year-to-date figure.
    for (start, end), value in flows.items():
        if not (350 <= days(start, end) <= 380) or end in quarterly:
            continue
        nine_months = [v for (s, e), v in flows.items()
                       if abs(days(s, start)) <= 5 and 250 <= days(s, e) <= 290 and e < end]
        if nine_months:
            quarterly[end] = value - nine_months[0]

    def point(end: dt.date, income: float | None) -> list:
        return [end.isoformat(), income, debt.get(end)]

    quarter_ends = sorted(quarterly)[-QUARTERS:]
    annual_ends = sorted(annual)[-YEARS:]
    return {
        "name": name,
        "kind": "stock",
        "currency": "BRL",
        "quarterly": [point(end, quarterly.get(end)) for end in quarter_ends],
        "annual": [point(end, annual.get(end)) for end in annual_ends],
    }


# --- Real estate funds ------------------------------------------------------

def fii_directory(year: int) -> dict[str, dict]:
    """FII ticker -> {cnpj, name}. Tickers are the ISIN's four-letter code plus '11'."""
    path = fetch(f"{BASE}/FII/DOC/INF_TRIMESTRAL/DADOS/inf_trimestral_fii_{year}.zip")
    candidates: dict[str, dict[str, dict]] = defaultdict(dict)
    for row in rows_in_zip(path, f"inf_trimestral_fii_geral_{year}.csv"):
        isin = row.get("Codigo_ISIN", "")
        if row.get("Mercado_Negociacao_Bolsa", "").strip() != "Sim":
            continue
        if not isin.startswith("BR") or len(isin) < 8:
            continue
        cnpj = fund_cnpj(row)
        name = row.get("Nome_Fundo_Classe") or row.get("Nome_Fundo") or ""
        candidates[isin[2:6] + "11"][cnpj] = {"cnpj": cnpj, "name": name.strip()}
    directory = {}
    for ticker, cnpj in FII_OVERRIDES.items():
        for options in candidates.values():
            if cnpj in options:
                directory[ticker] = options[cnpj]
    for ticker, options in candidates.items():
        if ticker in directory:
            continue
        if len(options) == 1:
            directory[ticker] = next(iter(options.values()))
        else:
            log(f"  ambiguous FII ticker {ticker}: {len(options)} funds, skipped")
    return directory


def build_fii(cnpj: str, name: str, years: range) -> dict:
    values: dict[dt.date, tuple[float, int]] = {}
    for year in years:
        path = fetch(f"{BASE}/FII/DOC/INF_TRIMESTRAL/DADOS/inf_trimestral_fii_{year}.zip")
        if path is None:
            continue
        for row in rows_in_zip(path, f"inf_trimestral_fii_resultado_contabil_financeiro_{year}.csv"):
            if fund_cnpj(row) != cnpj or not row.get("Resultado_Liquido_Total_Contabil"):
                continue
            end = to_date(row["Data_Referencia"])
            version = int(row["Versao"])
            current = values.get(end)
            if current is None or version > current[1]:
                values[end] = (float(row["Resultado_Liquido_Total_Contabil"]), version)

    quarter_ends = sorted(values)[-QUARTERS:]
    # Annual figure = sum of the four quarters, only when all four are reported.
    annual_points = []
    for end in [e for e in sorted(values) if e.month == 12][-YEARS:]:
        group = [e for e in values if e.year == end.year]
        if len(group) == 4:
            annual_points.append([end.isoformat(), sum(values[e][0] for e in group), None])
    return {
        "name": name,
        "kind": "fii",
        "currency": "BRL",
        "quarterly": [[end.isoformat(), values[end][0], None] for end in quarter_ends],
        "annual": annual_points,
    }


def main() -> None:
    tickers = config_tickers()
    log(f"tickers in config: {', '.join(tickers)}")

    fca_year = latest_year_with(f"{BASE}/CIA_ABERTA/DOC/FCA/DADOS/fca_cia_aberta_{{year}}.zip", range(LAST_YEAR, FIRST_YEAR - 1, -1))
    stocks = stock_directory(fca_year)
    fii_year = latest_year_with(f"{BASE}/FII/DOC/INF_TRIMESTRAL/DADOS/inf_trimestral_fii_{{year}}.zip", range(LAST_YEAR, FIRST_YEAR - 1, -1))
    funds = fii_directory(fii_year)

    output: dict[str, dict] = {}
    for ticker in tickers:
        if ticker in stocks:
            log(f"stock {ticker}")
            entry = stocks[ticker]
            output[ticker] = {"cnpj": entry["cnpj"], **build_stock(entry["cnpj"], entry["name"])}
        elif ticker in funds:
            log(f"fii {ticker}")
            entry = funds[ticker]
            output[ticker] = {"cnpj": entry["cnpj"], **build_fii(entry["cnpj"], entry["name"], range(FIRST_YEAR, LAST_YEAR + 1))}
        else:
            log(f"no CVM data for {ticker}")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "generatedAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "CVM dados abertos (ITR, DFP, informe trimestral de FII)",
        "tickers": output,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    log(f"wrote {OUT.relative_to(ROOT)} with {len(output)} tickers")


if __name__ == "__main__":
    main()
