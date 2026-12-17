"""Merge the reviewed 81st-session coding into docs/data/s81_coding.json and write the CSV downloads.

Reads coding/review/final-N.json (falls back to coding/coded/batch-N.json, marked
`review: pending`, so the site can be previewed before review completes). Every one of the
session's statements gets a record; statements with no candidate passage are `none`,
`in_net: false`.
"""

from __future__ import annotations

import csv
import json
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import terms as T  # noqa: E402

DATA = ROOT / "docs" / "data"
DL = DATA / "downloads"

FRAMINGS = {
    "democracy": (
        "Democracy, elections & public trust",
        "A threat to democratic institutions, elections, social trust and public debate",
    ),
    "conflict_security": (
        "Conflict, war & security",
        "Information warfare, hybrid threats, propaganda in armed conflict, state-backed campaigns",
    ),
    "ai_tech": (
        "AI & emerging technology",
        "Driven or amplified by AI, deepfakes, algorithms and synthetic content",
    ),
    "hate_cohesion": (
        "Hate speech & social cohesion",
        "Hate speech, racism, xenophobia, religious hatred, extremism, polarisation",
    ),
    "platforms_governance": (
        "Platforms & digital governance",
        "Platform accountability, regulation of online space, the Global Digital Compact",
    ),
    "un_multilateralism": (
        "The UN & multilateralism",
        "Aimed at the UN, peacekeepers or humanitarians; eroding trust in multilateralism",
    ),
    "health_climate_science": (
        "Health, climate & science",
        "Infodemic, health misinformation, climate disinformation, attacks on science",
    ),
    "targeted": (
        "Target of campaigns",
        "The country says it is itself the target of disinformation or propaganda",
    ),
    "media_freedom": (
        "Media freedom & journalism",
        "Press freedom, independent media and the safety of journalists as the answer",
    ),
    "literacy_resilience": (
        "Literacy, education & resilience",
        "Media and digital literacy, critical thinking, education, societal resilience",
    ),
    "sovereignty": (
        "Sovereignty & non-interference",
        "Information security, non-interference, narrative dominance by powerful states",
    ),
    "development_divide": (
        "Development & the digital divide",
        "Unequal capacity, the Global South's access and voice, need for support",
    ),
}
TYPES = {
    "action": ("Action taken", "Something the country has done or is doing"),
    "pledge": ("Pledge", "A future action the country commits itself to"),
    "support": (
        "Endorsement",
        "Support for, or joining, a named international initiative",
    ),
    "call": ("Call on others", "Asks others to act; recorded, but not a commitment"),
}
THEMES = {
    "legislation_regulation": "Legislation & regulation",
    "institutions_programmes": "National institutions & programmes",
    "education_literacy": "Education & literacy",
    "international_cooperation": "International cooperation",
    "un_frameworks": "UN frameworks",
    "ai_governance": "AI governance",
    "media_freedom": "Media freedom",
    "capacity_financing": "Capacity & financing",
    "platform_accountability": "Platform accountability",
}
ADDRESSES = {"central", "substantive", "passing"}


def load_json(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def main() -> None:
    roster = {r["iso"]: r for r in load_json(DATA / "s81_roster.json")}
    countries = load_json(DATA / "countries.json")
    records, logs, review_state = {}, {}, Counter()
    for b in sorted((ROOT / "coding" / "batches").glob("batch-*.json")):
        n = b.stem.split("-")[1]
        final = ROOT / "coding" / "review" / f"final-{n}.json"
        log = ROOT / "coding" / "review" / f"log-{n}.json"
        if final.exists():
            for r in load_json(final):
                records[r["iso"]] = r
            if log.exists():
                for e in load_json(log):
                    logs[e["iso"]] = e
        else:
            for r in load_json(ROOT / "coding" / "coded" / b.name):
                records[r["iso"]] = r
                logs[r["iso"]] = {"verdict": "pending", "changes": []}

    # Lead-coder harmonisation across review batches: each entry is applied on top of the
    # reviewed record and logged on it, so the reviewers' own files stay untouched.
    harm = ROOT / "coding" / "review" / "harmonise.json"
    for h in load_json(harm) if harm.exists() else []:
        r = records[h["iso"]]
        before = r["relevance"]
        r.update(h.get("set", {}))
        r["commitments"] = r.get("commitments", []) + h.get("add_commitments", [])
        lg = logs.setdefault(h["iso"], {"verdict": "unlogged", "changes": []})
        lg["changes"] = lg.get("changes", []) + [
            f"Harmonisation across batches ({before} → {r['relevance']}): {h['why']}"
            if r["relevance"] != before
            else f"Harmonisation across batches: {h['why']}"
        ]
        lg["harmonised"] = True

    # the records exactly as published, per batch, so verify_coding can check them:
    #   python pipeline/verify_coding.py --all --dir coding/final
    fin = ROOT / "coding" / "final"
    fin.mkdir(exist_ok=True)
    for b in sorted((ROOT / "coding" / "batches").glob("batch-*.json")):
        isos = [c["iso"] for c in load_json(b)]
        (fin / b.name).write_text(
            json.dumps(
                [records[i] for i in isos if i in records], ensure_ascii=False, indent=1
            ),
            encoding="utf-8",
        )
    out = []
    for iso, ro in sorted(roster.items(), key=lambda kv: kv[1]["name"]):
        r = records.get(iso)
        c = countries[iso]
        base = {
            "iso": iso,
            "country": ro["name"],
            "speaker": ro["speaker"],
            "post": ro["post"],
            "source": ro["source"],
            "url": ro["url"],
            "words": ro["words"],
            "continent": c["continent"],
            "subregion": c["subregion"],
            "groups": c["groups"],
            "keyword_terms": ro["terms"],
        }
        if r is None:
            base.update(
                {
                    "in_net": False,
                    "relevance": "none",
                    "relevance_reason": "No candidate passage in the statement.",
                    "summary": "",
                    "framings": [],
                    "quotes": [],
                    "framing_evidence": {},
                    "commitments": [],
                    "attributed_to": [],
                    "notes": "",
                    "review": {"verdict": "not_in_net", "changes": []},
                }
            )
        else:
            lg = logs.get(iso, {"verdict": "unlogged", "changes": []})
            base.update(
                {
                    k: r.get(k)
                    for k in (
                        "relevance",
                        "relevance_reason",
                        "summary",
                        "framings",
                        "quotes",
                        "framing_evidence",
                        "commitments",
                        "attributed_to",
                        "notes",
                    )
                }
            )
            base["in_net"] = True
            base["review"] = {
                "verdict": lg.get("verdict"),
                "changes": lg.get("changes", []),
            }
            review_state[lg.get("verdict")] += 1
        out.append(base)

    # keyword vs reading reconciliation: every disagreement, listed
    def has(fams, terms):
        return any(T.BY_ID[k].family in fams for k in terms)

    recon = []
    for r in out:
        kw = has(T.INDEX_FAMILIES, r["keyword_terms"])
        rd = r["relevance"] in ADDRESSES
        if kw != rd:
            recon.append(
                {
                    "iso": r["iso"],
                    "country": r["country"],
                    "keyword": kw,
                    "reading": r["relevance"],
                    "terms": sorted(
                        k
                        for k in r["keyword_terms"]
                        if T.BY_ID[k].family in T.INDEX_FAMILIES
                    ),
                    "reason": r["relevance_reason"],
                }
            )
    addressed = [r for r in out if r["relevance"] in ADDRESSES]
    stats = {
        "statements": len(out),
        "in_net": sum(r["in_net"] for r in out),
        "relevance": dict(Counter(r["relevance"] for r in out)),
        "addressed": len(addressed),
        "keyword_expanded": sum(has(T.INDEX_FAMILIES, r["keyword_terms"]) for r in out),
        "commitment_types": dict(
            Counter(c["type"] for r in addressed for c in r["commitments"])
        ),
        "with_commitment": sum(
            any(c["type"] != "call" for c in r["commitments"]) for r in addressed
        ),
        "framings": {k: sum(k in r["framings"] for r in addressed) for k in FRAMINGS},
        "review": dict(review_state),
        "revised": sum(1 for r in out if r["review"]["verdict"] == "revised"),
    }
    doc = {
        "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "framings": {k: {"label": a, "blurb": b} for k, (a, b) in FRAMINGS.items()},
        "types": {k: {"label": a, "blurb": b} for k, (a, b) in TYPES.items()},
        "themes": THEMES,
        "records": out,
        "reconciliation": recon,
        "stats": stats,
    }
    (DATA / "s81_coding.json").write_text(
        json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    # ---------------------------------------------------------------- downloads
    DL.mkdir(parents=True, exist_ok=True)
    with (DL / "session81_coding.csv").open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(
            [
                "iso3",
                "country",
                "continent",
                "groups",
                "speaker",
                "post",
                "text_source",
                "relevance",
                "summary",
                "framings",
                "n_commitments",
                "n_calls",
                "attributed_to",
                "key_quote",
                "review",
                "statement_url",
            ]
        )
        for r in out:
            w.writerow(
                [
                    r["iso"],
                    r["country"],
                    r["continent"],
                    ";".join(r["groups"]),
                    r["speaker"],
                    r["post"],
                    r["source"],
                    r["relevance"],
                    r["summary"],
                    ";".join(r["framings"]),
                    sum(c["type"] != "call" for c in r["commitments"]),
                    sum(c["type"] == "call" for c in r["commitments"]),
                    ";".join(r["attributed_to"]),
                    r["quotes"][0]["text"] if r["quotes"] else "",
                    r["review"]["verdict"],
                    r["url"],
                ]
            )
    with (DL / "session81_commitments.csv").open(
        "w", newline="", encoding="utf-8-sig"
    ) as f:
        w = csv.writer(f)
        w.writerow(
            [
                "iso3",
                "country",
                "continent",
                "groups",
                "type",
                "theme",
                "commitment_verbatim",
                "relevance",
                "statement_url",
            ]
        )
        for r in out:
            for c in r["commitments"]:
                w.writerow(
                    [
                        r["iso"],
                        r["country"],
                        r["continent"],
                        ";".join(r["groups"]),
                        c["type"],
                        THEMES[c["theme"]],
                        c["text"],
                        r["relevance"],
                        r["url"],
                    ]
                )
    fams = list(T.FAMILIES)
    with (DL / "country_year.csv").open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(
            ["iso3", "country", "year", "session", "words"]
            + [f"mentions_{x}" for x in fams]
            + [t.id for t in T.TERMS]
        )
        for iso, c in sorted(countries.items(), key=lambda kv: kv[1]["name"]):
            for y, row in c["years"].items():
                t = row[1] if len(row) > 1 else {}
                fam = Counter()
                for k, n in t.items():
                    fam[T.BY_ID[k].family] += n
                w.writerow(
                    [iso, c["name"], y, int(y) - 1945, row[0]]
                    + [fam[x] for x in fams]
                    + [t.get(tt.id, 0) for tt in T.TERMS]
                )
    kw = load_json(DATA / "kwic.json")
    with (DL / "mentions.csv").open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(
            [
                "year",
                "iso3",
                "country",
                "term",
                "family",
                "left_context",
                "match",
                "right_context",
            ]
        )
        for i, tid, left, mid, right in kw["rows"]:
            _sid, iso, year, _s = kw["speeches"][i]
            w.writerow(
                [
                    year,
                    iso,
                    countries[iso]["name"],
                    T.BY_ID[tid].label,
                    T.BY_ID[tid].family,
                    left,
                    mid,
                    right,
                ]
            )
    print(json.dumps(stats, indent=1))
    print(
        f"reconciliation: {len(recon)} statements where keywords and reading disagree"
    )


if __name__ == "__main__":
    main()
