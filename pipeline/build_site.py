"""Assemble docs/*.html from site_src/_layout.html + site_src/pages/*.html.

Each page starts with a JSON header in an HTML comment:
    <!--{"title": "...", "nav": "atlas", "desc": "...", "script": "atlas.js"}-->
Shared figures in the masthead come from docs/data/meta.json, so they cannot drift
from the data the pages load.
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "site_src"
DOCS = ROOT / "docs"
REPO = "https://github.com/MafiAtUN/unga-misinformation-analysis"

NAV = [
    ("overview", "index.html", "Overview"),
    ("atlas", "atlas.html", "Atlas"),
    ("timeline", "timeline.html", "Eighty years"),
    ("session81", "session81.html", "81st session"),
    ("commitments", "commitments.html", "Commitments"),
    ("countries", "countries.html", "Countries"),
    ("explorer", "explorer.html", "Search"),
    ("method", "method.html", "Method"),
]


def main() -> None:
    meta = json.loads((DOCS / "data" / "meta.json").read_text(encoding="utf-8"))
    layout = (SRC / "_layout.html").read_text(encoding="utf-8")
    # cache-busting version: hash of css + js
    h = hashlib.sha1()
    for p in sorted((DOCS / "assets").rglob("*")):
        if p.suffix in {".css", ".js"} and "vendor" not in p.parts:
            h.update(p.read_bytes())
    v = h.hexdigest()[:8]
    # data version: fetches carry it, so a deploy never pairs new code with cached data
    dh = hashlib.sha1()
    for p in sorted((DOCS / "data").glob("*.json")):
        dh.update(p.read_bytes())
    dv = dh.hexdigest()[:8]
    for page in sorted((SRC / "pages").glob("*.html")):
        raw = page.read_text(encoding="utf-8")
        m = re.match(r"\s*<!--(\{.*?\})-->\s*", raw, re.S)
        if not m:
            raise SystemExit(f"{page.name}: missing JSON header")
        head = json.loads(m.group(1))
        body = raw[m.end() :]
        CUR = ' aria-current="page"'
        navlinks = "".join(
            '<li><a href="%s"%s><span>%02d</span>%s</a></li>' % (href, CUR if key == head["nav"] else "", i, label)
            for i, (key, href, label) in enumerate(NAV, 1)
        )
        footlinks = "".join(
            f'<li><a href="{href}">{label}</a></li>' for key, href, label in NAV
        )
        tokens = {
            "title": head["title"],
            "desc": head["desc"],
            "nav": head["nav"],
            "script": head["script"],
            "extra_head": head.get("extra", ""),
            "navlinks": navlinks,
            "footlinks": footlinks,
            "content": body,
            "v": v,
            "dv": dv,
            "repo": REPO,
            "speeches": f"{meta['corpus']['speeches']:,}",
            "n_terms": str(len(meta["terms"])),
            "last_year": str(meta["corpus"]["last_year"]),
            "generated": meta["generated"][:10],
        }
        html = re.sub(r"\{\{(\w+)\}\}", lambda mm: tokens[mm.group(1)], layout)
        left = re.findall(r"\{\{\w+\}\}", html)
        if left:
            raise SystemExit(f"{page.name}: unfilled tokens {left}")
        out = DOCS / ("index.html" if head["nav"] == "overview" else page.name)
        out.write_text(html, encoding="utf-8")
        print(f"  {out.name}")
    (DOCS / ".nojekyll").write_text("")


if __name__ == "__main__":
    main()
