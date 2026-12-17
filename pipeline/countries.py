"""Country metadata keyed on ISO3, from the UN M49-based reference file in reference/.

Never join on country NAME: the reference uses formal UN names ("Russian Federation",
"Viet Nam") and the corpus uses common ones. Everything here is keyed on ISO3.
"""

from __future__ import annotations

import csv
from collections import defaultdict
from pathlib import Path

REF = Path(__file__).resolve().parent.parent / "reference" / "aggregates.csv"

CONTINENTS = ["Africa", "Americas", "Asia", "Europe", "Oceania"]
SUBREGIONS = [
    "Northern Africa",
    "Eastern Africa",
    "Middle Africa",
    "Southern Africa",
    "Western Africa",
    "Caribbean",
    "Central America",
    "South America",
    "Northern America",
    "Central Asia",
    "Eastern Asia",
    "South-eastern Asia",
    "Southern Asia",
    "Western Asia",
    "Eastern Europe",
    "Northern Europe",
    "Southern Europe",
    "Western Europe",
    "Australia and New Zealand",
    "Melanesia",
    "Micronesia",
    "Polynesia",
]
# Groups worth filtering by when the purpose is tailoring support.
GROUPS = {
    "LDC": "Least Developed Countries (LDC)",
    "LLDC": "Land Locked Developing Countries (LLDC)",
    "SIDS": "Small Island Developing States (SIDS)",
    "FCS": "Fragile and Conflict-Affected Situations ",  # trailing space is in the source file
    "LIC": "Low income",
    "LMIC": "Lower middle income",
    "UMIC": "Upper middle income",
    "HIC": "High income",
    "OECD": "OECD member",
}
GROUP_LABELS = {
    "LDC": "Least developed countries",
    "LLDC": "Landlocked developing countries",
    "SIDS": "Small island developing States",
    "FCS": "Fragile & conflict-affected",
    "LIC": "Low income",
    "LMIC": "Lower-middle income",
    "UMIC": "Upper-middle income",
    "HIC": "High income",
    "OECD": "OECD members",
}

# Entities in the corpus with no modern M49 row. Shown, never mapped.
HISTORICAL = {
    "CSK": ("Czechoslovakia", "Europe", "Eastern Europe"),
    "DDR": ("East Germany", "Europe", "Western Europe"),
    "YMD": ("Yemen (Democratic)", "Asia", "Western Asia"),
    "YUG": ("Yugoslavia", "Europe", "Southern Europe"),
    "EU": ("European Union", "Europe", None),
}


def load() -> dict[str, dict]:
    groups: dict[str, set] = defaultdict(set)
    m49: dict[str, str] = {}
    formal: dict[str, str] = {}
    for r in csv.DictReader(REF.open(encoding="utf-8")):
        groups[r["iso3"]].add(r["country_grouping"])
        m49[r["iso3"]] = r["M49 Code"].zfill(3)
        formal[r["iso3"]] = r["Country or Area"]
    out = {}
    for iso, gs in groups.items():
        cont = next((c for c in CONTINENTS if c in gs), None)
        sub = next((s for s in SUBREGIONS if s in gs), None)
        out[iso] = {
            "m49": m49[iso],
            "formal": formal[iso],
            "continent": cont,
            "subregion": sub,
            "groups": sorted(k for k, v in GROUPS.items() if v in gs),
        }
    return out
