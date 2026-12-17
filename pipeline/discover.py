"""Find the phrases that cluster around the commissioned terms, and measure the candidates
that were considered and left out.

This is how the "related" vocabulary was checked, made reproducible. For every statement
from 2015 on, take a window of WINDOW characters either side of each match of a
commissioned term (``user=True``), and compare two- and three-word phrases inside those
windows with the same statements as a whole. A phrase scores by how much more often it
occurs near the terms than elsewhere (log ratio of rates), and must occur in at least
MIN_DOCS distinct statements so that one speech repeating itself cannot lead the table.

It also counts each rejected candidate across the whole corpus and writes a fixed random
sample of its contexts, so the reasons on the Method page can be checked by reading.

    python pipeline/discover.py --db <copy of unga_vector.db>

Writes docs/data/discovery.json. Read-only on the database.
"""

from __future__ import annotations

import argparse
import json
import math
import random
import re
from collections import Counter, defaultdict
from pathlib import Path

import duckdb

from terms import TERMS

ROOT = Path(__file__).resolve().parents[1]
FROM_YEAR = 2015
WINDOW = 400
MIN_DOCS = 6
TOP = 40
SAMPLE = 30
SEED = 81

STOP = set(
    """a an the and or but of to in on at by for with from as is are was were be been being this that these those
    it its we our us they their them he his she her i my you your not no nor so such than then there here which who whom
    whose what when where why how all any both each few more most other some own same can will just should would could
    may might must shall also very into over under again further once only too s t do does did doing have has had having
    mr madam president secretary general assembly united nations session year years""".split()
)

# Candidates measured and NOT added to the counted vocabulary. The pattern is what was
# measured; the sample is what the reason on the Method page was checked against.
CANDIDATES = {
    "foreign_interference": r"\bforeign\s+interference\b",
    "false_claims": r"\bfalse\s+(claims?|accusations?|allegations?)\b",
    "incitement_to_violence": r"\bincitement\s+to\s+violence\b",
}

WORD = re.compile(r"[a-z]+(?:-[a-z]+)?")


def phrases(text: str) -> list[str]:
    w = WORD.findall(text.lower())
    out = []
    for n in (2, 3):
        for i in range(len(w) - n + 1):
            g = w[i : i + n]
            if g[0] in STOP or g[-1] in STOP or any(len(x) < 2 for x in g):
                continue
            out.append(" ".join(g))
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--out", default=str(ROOT / "docs" / "data" / "discovery.json"))
    a = ap.parse_args()
    con = duckdb.connect(a.db, read_only=True)
    rows = con.execute(
        "SELECT id, country_code, year, speech_text FROM speeches WHERE year >= ? ORDER BY id",
        [FROM_YEAR],
    ).fetchall()
    commissioned = [t for t in TERMS if t.user]
    near, near_docs, base = Counter(), defaultdict(set), Counter()
    n_windows = 0
    for sid, _iso, _y, text in rows:
        text = text or ""
        base.update(phrases(text))
        spans = []
        for t in commissioned:
            for m in t.rx.finditer(text):
                spans.append(
                    (max(0, m.start() - WINDOW), min(len(text), m.end() + WINDOW))
                )
        if not spans:
            continue
        spans.sort()
        merged = [list(spans[0])]
        for s, e in spans[1:]:
            if s <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], e)
            else:
                merged.append([s, e])
        for s, e in merged:
            n_windows += 1
            ps = phrases(text[s:e])
            near.update(ps)
            for p in set(ps):
                near_docs[p].add(sid)
    tn, tb = sum(near.values()), sum(base.values())
    scored = []
    for p, c in near.items():
        d = len(near_docs[p])
        if d < MIN_DOCS:
            continue
        lr = math.log2((c / tn) / (base[p] / tb))
        scored.append(
            {
                "phrase": p,
                "near": c,
                "statements": d,
                "corpus": base[p],
                "lift": round(lr, 2),
            }
        )
    scored.sort(key=lambda r: (-r["lift"], -r["statements"]))
    # The windows are centred on the commissioned terms, so those terms top the list by
    # construction ("hate speech" occurs near "hate speech"). A phrase that is nothing but
    # commissioned terms and function words says nothing new, so it is dropped and counted.
    def trivial(phrase: str) -> bool:
        rest = phrase
        for t in commissioned:
            rest = t.rx.sub(" ", rest)
        return all(w in STOP for w in WORD.findall(rest))

    seeds = [r["phrase"] for r in scored if trivial(r["phrase"])]
    top = [r for r in scored if not trivial(r["phrase"])][:TOP]

    # rejected candidates: whole corpus
    allrows = con.execute(
        "SELECT country_name, year, speech_text FROM speeches ORDER BY id"
    ).fetchall()
    cand = {}
    rnd = random.Random(SEED)
    lp = Path(__file__).with_name("candidate_labels.json")
    labels = json.loads(lp.read_text(encoding="utf-8")) if lp.exists() else {}
    for cid, pat in CANDIDATES.items():
        rx = re.compile(pat, re.IGNORECASE | re.ASCII)
        ctx, n_docs = [], 0
        for name, y, text in allrows:
            ms = list(rx.finditer(text or ""))
            if ms:
                n_docs += 1
                for m in ms:
                    ctx.append(
                        {
                            "country": name,
                            "year": y,
                            "left": " ".join(
                                text[max(0, m.start() - 220) : m.start()].split()
                            ),
                            "match": m.group(0),
                            "right": " ".join(text[m.end() : m.end() + 220].split()),
                        }
                    )
        sample = rnd.sample(ctx, min(SAMPLE, len(ctx)))
        sample.sort(key=lambda r: r["year"])
        # hand labels, read in full; an unlabelled row (corpus changed) stays None and
        # tests/test_claims.py fails until it is read
        lab = labels.get(cid, {})
        for r in sample:
            r["label"] = lab.get(f"{r['country']}|{r['year']}")
        cand[cid] = {
            "pattern": pat,
            "statements": n_docs,
            "occurrences": len(ctx),
            "sample": sample,
        }

    out = {
        "params": {
            "from_year": FROM_YEAR,
            "window_chars": WINDOW,
            "min_statements": MIN_DOCS,
            "seed": SEED,
        },
        "statements_scanned": len(rows),
        "windows": n_windows,
        "top": top,
        "seeds_dropped": seeds,
        "candidates": cand,
    }
    Path(a.out).write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(f"{len(rows)} statements from {FROM_YEAR}, {n_windows} windows; top phrases:")
    for r in top[:TOP]:
        print(f"  {r['lift']:>5}  {r['statements']:>4} stmts  {r['phrase']}")
    for k, v in cand.items():
        print(f"{k}: {v['statements']} statements, {v['occurrences']} occurrences")


if __name__ == "__main__":
    main()
