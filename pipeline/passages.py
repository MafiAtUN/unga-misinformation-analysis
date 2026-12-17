"""81st session: build the reading packs for qualitative coding.

A WIDE net, on purpose. The counted vocabulary (terms.py) is precise; here the aim is
recall, so the reader (an AI coder, then an independent AI reviewer) sees every passage that might concern information
integrity and decides. The extra cues below are never counted anywhere on the site.

Each passage is the matching sentence plus two sentences either side, overlapping
windows merged, whitespace normalised. Quotes coded from a passage are later checked
verbatim against the WHOLE statement (pipeline/verify_coding.py).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parent))
import terms as T  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
BATCHES = ROOT / "coding" / "batches"

RECALL_CUES = [
    r"\blies\b",
    r"\bfalsehoods?\b",
    r"\bfabricat\w+",
    r"\bfalse\b",
    r"\bmanipulat\w+",
    r"\bnarratives?\b",
    r"\balgorithm\w*",
    r"\bgenerative\s+(AI|artificial)",
    r"\bAI-generated\b",
    r"\bsynthetic\s+(media|content)\b",
    r"\b(reliable|accurate|trustworthy|verified|factual)\s+information\b",
    r"\baccess\s+to\s+information\b",
    r"\bfree\s+flow\s+of\s+information\b",
    r"\bfreedom\s+of\s+(expression|speech)\b",
    r"\bpolari[sz]\w+",
    r"\bextremist\s+(content|propaganda|narratives?)\b",
    r"\bslander\w*", r"\bfake\b", r"\bmislead\w*", r"\bdecepti\w+",
    r"\bonline\s+(harms?|safety|abuse|exploitation)\b", r"\bchildren\s+online\b",
    r"\b(drowning|flood\w*|deluge|overload\w*)\s+(in|of|with)\s+information\b",
    r"\bsmear\w*",
]
NET = re.compile(
    "|".join([t.pattern for t in T.TERMS] + RECALL_CUES), re.IGNORECASE | re.ASCII
)
SENT = re.compile(r"(?<=[.!?;])\s+(?=[\"'“‘(\[]?[A-Z0-9])")
WS = re.compile(r"\s+")


def sentences(text: str) -> list[str]:
    flat = WS.sub(" ", text).strip()
    return [s for s in SENT.split(flat) if s]


def passages(text: str, width: int = 2) -> list[str]:
    sents = sentences(text)
    hit = [i for i, s in enumerate(sents) if NET.search(s)]
    spans = []
    for i in hit:
        a, b = max(0, i - width), min(len(sents), i + width + 1)
        if spans and a <= spans[-1][1]:
            spans[-1][1] = max(spans[-1][1], b)
        else:
            spans.append([a, b])
    return [" ".join(sents[a:b]) for a, b in spans]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=os.environ.get("UNGA_DB"))
    ap.add_argument("--batches", type=int, default=5)
    args = ap.parse_args()
    con = duckdb.connect(args.db, read_only=True)
    rows = con.execute(
        """SELECT country_code, country_name, speech_text,
                  json_extract_string(metadata,'$.speaker'), json_extract_string(metadata,'$.post'),
                  json_extract_string(metadata,'$.chosen_source')
           FROM speeches WHERE session = 81 ORDER BY country_name"""
    ).fetchall()
    packs = []
    for iso, name, text, speaker, post, src in rows:
        ps = passages(text)
        if not ps:
            continue
        packs.append(
            {
                "iso": iso,
                "country": name,
                "speaker": speaker,
                "post": post,
                "text_source": src,
                "words_in_statement": len(text.split()),
                "passages": [{"id": f"p{i + 1}", "text": p} for i, p in enumerate(ps)],
            }
        )
    BATCHES.mkdir(parents=True, exist_ok=True)
    for old in BATCHES.glob("batch-*.json"):
        old.unlink()
    # balance by passage words, not by country count
    load = [0] * args.batches
    buckets = [[] for _ in range(args.batches)]
    for p in sorted(
        packs, key=lambda p: -sum(len(x["text"].split()) for x in p["passages"])
    ):
        i = load.index(min(load))
        buckets[i].append(p)
        load[i] += sum(len(x["text"].split()) for x in p["passages"])
    for i, b in enumerate(buckets, 1):
        b.sort(key=lambda p: p["country"])
        (BATCHES / f"batch-{i}.json").write_text(
            json.dumps(b, ensure_ascii=False, indent=1), encoding="utf-8"
        )
        print(f"batch-{i}: {len(b)} countries, {load[i - 1]:,} passage words")
    print(f"{len(packs)} of {len(rows)} statements have at least one candidate passage")


if __name__ == "__main__":
    main()
