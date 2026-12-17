"""Build review packs: each coded record + its passages + (unless coded `none`) the FULL statement.

The coders saw only sentence windows. Reviewers see the whole statement for every record
that touches the subject, so commitments and framings outside the windows can be caught
(the batch-4 coder found one: Gabon's digital-sector measures sat outside its passage).
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parent.parent
WS = re.compile(r"\s+")


def main(batches: list[str]) -> None:
    con = duckdb.connect(os.environ["UNGA_DB"], read_only=True)
    texts = {
        iso: WS.sub(" ", t).strip()
        for iso, t in con.execute(
            "SELECT country_code, speech_text FROM speeches WHERE session = 81"
        ).fetchall()
    }
    out_dir = ROOT / "coding" / "review"
    out_dir.mkdir(parents=True, exist_ok=True)
    for b in batches:
        coded = json.loads(
            (ROOT / "coding" / "coded" / f"batch-{b}.json").read_text(encoding="utf-8")
        )
        batch = {
            p["iso"]: p
            for p in json.loads(
                (ROOT / "coding" / "batches" / f"batch-{b}.json").read_text(
                    encoding="utf-8"
                )
            )
        }
        pack = []
        for r in coded:
            p = batch[r["iso"]]
            pack.append(
                {
                    "iso": r["iso"],
                    "country": r["country"],
                    "speaker": p["speaker"],
                    "post": p["post"],
                    "text_source": p["text_source"],
                    "coded": r,
                    "passages": p["passages"],
                    "full_statement": texts[r["iso"]]
                    if r["relevance"] != "none"
                    else None,
                }
            )
        path = out_dir / f"pack-{b}.json"
        path.write_text(
            json.dumps(pack, ensure_ascii=False, indent=1), encoding="utf-8"
        )
        words = sum(len((x["full_statement"] or "").split()) for x in pack)
        print(
            f"{path.name}: {len(pack)} records, {sum(1 for x in pack if x['full_statement'])} with full text ({words:,} words)"
        )


if __name__ == "__main__":
    main(sys.argv[1:])
