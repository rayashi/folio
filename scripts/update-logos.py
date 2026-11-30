#!/usr/bin/env python3
"""Download asset logos into public/logos and list them in data/logos.json.

Run with `npm run logos` after adding assets to app/config.ts. Logos are
stored locally so the app never hot-links a third party at runtime.

Sources, in order:
  1. SOURCES: explicit per-code URL. Used for FIIs, whose logo is the fund
     manager's brand, and for codes the general CDN does not know.
  2. Financial Modeling Prep's public logo CDN (stocks and ETFs, US and B3).
     It serves a generic placeholder for FIIs, so FIIs skip it.

Codes with no source keep the initials mark the UI draws as a fallback.
"""

import json
import re
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "logos"
MANIFEST = ROOT / "data" / "logos.json"
CONFIG = ROOT / "app" / "config.ts"

UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
)

KINEA = "https://www.kinea.com.br/wp-content/uploads/2026/07/cropped-fav_icon_kinea_novo-192x192.png"
PATRIA = "https://www.patria.com/icon.png"


def favicon(domain: str) -> str:
    return f"https://www.google.com/s2/favicons?domain={domain}&sz=128"


SOURCES = {
    "KNRI11": KINEA,
    # CSHG / Hedging-Griffo funds, now managed by Pátria.
    "HGLG11": PATRIA,
    "HGBS11": PATRIA,
    "HGRE11": PATRIA,
    "HGRU11": PATRIA,
    "BRCO11": favicon("bresco.com.br"),
    "XPML11": favicon("xpasset.com.br"),
    "JSRE11": favicon("safra.com.br"),
    "VISC11": favicon("vincipartners.com"),
    # Bradsaúde (Bradesco Saúde).
    "SAUD3": favicon("bradescoseguros.com.br"),
}

FMP = "https://financialmodelingprep.com/image-stock/{symbol}.png"
FII = re.compile(r"^[A-Z]{4}11$")


def codes() -> list[str]:
    found = re.findall(r'code:\s*"([A-Z0-9]+)"', CONFIG.read_text())
    return list(dict.fromkeys(found))


def fetch(url: str) -> bytes | None:
    request = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            body = response.read()
    except (urllib.error.URLError, TimeoutError):
        return None
    # Real logos are PNG files; 404 bodies and HTML are not.
    return body if body[:8] == b"\x89PNG\r\n\x1a\n" else None


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    have: list[str] = []
    missing: list[str] = []
    for code in codes():
        url = SOURCES.get(code)
        if url is None and not FII.match(code):
            symbol = f"{code}.SA" if re.search(r"\d", code) else code
            url = FMP.format(symbol=symbol)
        body = fetch(url) if url else None
        if body is None:
            missing.append(code)
            (OUT / f"{code}.png").unlink(missing_ok=True)
            continue
        (OUT / f"{code}.png").write_bytes(body)
        have.append(code)
        print(f"ok      {code}")

    for code in missing:
        print(f"missing {code}")
    MANIFEST.write_text(json.dumps({"codes": sorted(have)}, indent=2) + "\n")
    print(f"\n{len(have)} logos, {len(missing)} without one")


if __name__ == "__main__":
    main()
