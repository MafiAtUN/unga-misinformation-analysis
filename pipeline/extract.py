"""Corpus -> site data. Reads the UNGA corpus READ-ONLY; writes docs/data/*.json.

    python pipeline/extract.py --db /path/to/copy/of/unga_vector.db

Point --db at a COPY: the platform app holds a read-write lock on the live file
whenever it is running, and this script must never be the thing that blocks it.
Nothing here writes to the database.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parent))
import countries as C  # noqa: E402
import terms as T  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "data"
WS = re.compile(r"\s+")
CTX = 240  # characters of context either side of a match in the explorer


def norm(s: str) -> str:
    return WS.sub(" ", s).strip()


def snippet(text: str, a: int, b: int, width: int = CTX) -> tuple[str, str, str]:
    s, e = max(0, a - width), min(len(text), b + width)
    left, right = text[s:a], text[b:e]
    if s > 0:  # start on a word
        sp = left.find(" ")
        left = "…" + left[sp + 1 :] if 0 <= sp < 40 else "…" + left
    if e < len(text):
        sp = right.rfind(" ")
        right = (right[:sp] if sp > len(right) - 40 else right) + "…"
    return norm(left), norm(text[a:b]), norm(right)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--db",
        default=os.environ.get("UNGA_DB"),
        required=os.environ.get("UNGA_DB") is None,
    )
    args = ap.parse_args()
    t0 = time.time()
    con = duckdb.connect(args.db, read_only=True)
    rows = con.execute(
        """
        SELECT id, country_code, country_name, session, year, speech_text,
               len(string_split_regex(trim(speech_text), '\\s+')) AS words,
               json_extract_string(metadata, '$.chosen_source') AS src,
               json_extract_string(metadata, '$.speaker') AS speaker,
               json_extract_string(metadata, '$.post') AS post,
               json_extract_string(metadata, '$.url') AS url,
               json_extract_string(metadata, '$.release_date') AS released
        FROM speeches ORDER BY year, country_code
        """
    ).fetchall()
    print(f"{len(rows)} speeches read in {time.time() - t0:.1f}s", flush=True)

    ref = C.load()
    terms = T.TERMS
    fam_terms = defaultdict(list)
    for t in terms:
        fam_terms[t.family].append(t.id)

    # ------------------------------------------------------------------ match everything
    years: dict[int, dict] = {}
    country_years: dict[str, dict[int, dict]] = defaultdict(dict)
    names: dict[str, Counter] = defaultdict(Counter)
    speeches_out = []  # one row per speech with any hit
    kwic = []  # every match with context
    firsts: dict[str, dict] = {}
    s81 = []
    for (
        sid,
        iso,
        name,
        session,
        year,
        text,
        words,
        src,
        speaker,
        post,
        url,
        released,
    ) in rows:
        names[iso][name] += 1
        y = years.setdefault(
            year,
            {
                "speeches": 0,
                "words": 0,
                "terms": Counter(),
                "occ": Counter(),
                "families": Counter(),
                "core": 0,
                "expanded": 0,
                "countries": [],
            },
        )
        y["speeches"] += 1
        y["words"] += words
        y["countries"].append(iso)
        counts = {}
        for t in terms:
            ms = list(t.rx.finditer(text))
            if not ms:
                continue
            counts[t.id] = len(ms)
            for m in ms:
                left, mid, right = snippet(text, m.start(), m.end())
                kwic.append([sid, t.id, left, mid, right])
            if t.id not in firsts:
                left, mid, right = snippet(text, ms[0].start(), ms[0].end(), 320)
                firsts[t.id] = {
                    "year": year,
                    "iso": iso,
                    "name": name,
                    "session": session,
                    "left": left,
                    "match": mid,
                    "right": right,
                }
        fams = {T.BY_ID[k].family for k in counts}
        core = any(T.BY_ID[k].family == "core" for k in counts)
        expanded = any(T.BY_ID[k].family in T.INDEX_FAMILIES for k in counts)
        for k, n in counts.items():
            y["terms"][k] += 1
            y["occ"][k] += n
        for f in fams:
            y["families"][f] += 1
        y["core"] += core
        y["expanded"] += expanded
        cy = {"words": words, "terms": counts, "speech": sid}
        country_years[iso][year] = cy
        if counts:
            speeches_out.append([sid, iso, year, session, words, counts])
        if session == 81:
            s81.append(
                {
                    "speech": sid,
                    "iso": iso,
                    "name": name,
                    "words": words,
                    "source": src,
                    "speaker": speaker,
                    "post": post,
                    "url": url,
                    "released": released,
                    "terms": counts,
                }
            )
    print(
        f"matched in {time.time() - t0:.1f}s: {len(speeches_out)} speeches with a hit, {len(kwic)} matches",
        flush=True,
    )

    # ------------------------------------------------------------------ countries
    corpus_name = {iso: c.most_common(1)[0][0] for iso, c in names.items()}
    countries = {}
    for iso, ys in country_years.items():
        r = ref.get(iso)
        hist = C.HISTORICAL.get(iso)
        spoke = sorted(ys)
        tot_terms = Counter()
        for y_, d in ys.items():
            for k, n in d["terms"].items():
                tot_terms[k] += n
        countries[iso] = {
            "name": corpus_name[iso],
            "m49": r["m49"] if r else None,
            "continent": (r or {}).get("continent") or (hist[1] if hist else None),
            "subregion": (r or {}).get("subregion") or (hist[2] if hist else None),
            "groups": (r or {}).get("groups", []),
            "historical": iso in C.HISTORICAL and iso != "EU",
            "first": spoke[0],
            "last": spoke[-1],
            "n": len(spoke),
            "words": sum(d["words"] for d in ys.values()),
            # year -> [words, {term: occurrences}] ; only years with hits carry terms
            "years": {
                str(y_): [d["words"], d["terms"]] if d["terms"] else [d["words"]]
                for y_, d in sorted(ys.items())
            },
            "totals": dict(tot_terms),
        }

    # ------------------------------------------------------------------ write
    OUT.mkdir(parents=True, exist_ok=True)
    total_words = sum(v["words"] for v in years.values())
    meta = {
        "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "corpus": {
            "speeches": len(rows),
            "countries": len(countries),
            "words": total_words,
            "first_year": min(years),
            "last_year": max(years),
            "sessions": len({r[3] for r in rows}),
        },
        "s81": {
            "statements": len(s81),
            "sources": dict(Counter(r["source"] for r in s81)),
        },
        "families": T.FAMILIES,
        "index_families": list(T.INDEX_FAMILIES),
        "terms": [
            {
                "id": t.id,
                "label": t.label,
                "family": t.family,
                "pattern": t.pattern,
                "user": t.user,
                "requested_as": t.requested_as,
                "note": t.note,
                "speeches": sum(y["terms"][t.id] for y in years.values()),
                "occurrences": sum(y["occ"][t.id] for y in years.values()),
            }
            for t in terms
        ],
        "notes": T.NOTES,
        "group_labels": C.GROUP_LABELS,
        "firsts": firsts,
    }
    years_out = {
        str(y): {
            "speeches": d["speeches"],
            "words": d["words"],
            "core": d["core"],
            "expanded": d["expanded"],
            "families": dict(d["families"]),
            "terms": dict(d["terms"]),
            "occ": dict(d["occ"]),
        }
        for y, d in sorted(years.items())
    }
    speech_index = {r[0]: i for i, r in enumerate(speeches_out)}
    kw = {
        "speeches": [[r[0], r[1], r[2], r[3]] for r in speeches_out],
        "rows": [[speech_index[k[0]], k[1], k[2], k[3], k[4]] for k in kwic],
    }

    def dump(name, obj):
        p = OUT / name
        p.write_text(
            json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
        print(f"  {name:22} {p.stat().st_size / 1024:8.1f} KB")

    dump("meta.json", meta)
    dump("years.json", years_out)
    dump("countries.json", countries)
    dump("hits.json", speeches_out)
    dump("kwic.json", kw)
    dump("s81_roster.json", s81)
    print(f"done in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
