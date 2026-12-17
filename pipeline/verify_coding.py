"""Mechanical verification of the 81st-session coding. Fails loudly; prints every problem.

    python pipeline/verify_coding.py coding/coded/batch-1.json [--batch coding/batches/batch-1.json]
    python pipeline/verify_coding.py --all

Checks, for every record:
  * the country is in the batch, coded exactly once, and every batch country is coded
  * enums: relevance, framings, commitment type and theme
  * every quote and commitment is a CONTIGUOUS, VERBATIM span of the passage it names,
    and of the whole statement in the corpus (whitespace-normalised) when UNGA_DB is set
  * every framing cites at least one quote id that exists; no evidence for an unassigned framing
  * quote/commitment counts and lengths within the codebook's limits
  * summary length; empty summary only for `none`
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RELEVANCE = {"central", "substantive", "passing", "adjacent", "none"}
ADDRESSES = {"central", "substantive", "passing"}
FRAMINGS = {
    "democracy",
    "conflict_security",
    "ai_tech",
    "hate_cohesion",
    "platforms_governance",
    "un_multilateralism",
    "health_climate_science",
    "targeted",
    "media_freedom",
    "literacy_resilience",
    "sovereignty",
    "development_divide",
}
CTYPES = {"pledge", "action", "support", "call"}
THEMES = {
    "legislation_regulation",
    "institutions_programmes",
    "education_literacy",
    "international_cooperation",
    "un_frameworks",
    "ai_governance",
    "media_freedom",
    "capacity_financing",
    "platform_accountability",
}
WS = re.compile(r"\s+")


def norm(s: str) -> str:
    return WS.sub(" ", s).strip()


def corpus_texts() -> dict[str, str]:
    db = os.environ.get("UNGA_DB")
    if not db:
        return {}
    import duckdb

    con = duckdb.connect(db, read_only=True)
    return {
        iso: norm(t)
        for iso, t in con.execute(
            "SELECT country_code, speech_text FROM speeches WHERE session = 81"
        ).fetchall()
    }


def words(s: str) -> int:
    return len(s.split())


def verify(coded_path: Path, batch_path: Path, texts: dict[str, str]) -> list[str]:
    errs: list[str] = []
    try:
        coded = json.loads(coded_path.read_text(encoding="utf-8"))
    except Exception as e:  # noqa: BLE001
        return [f"{coded_path.name}: not valid JSON: {e}"]
    batch = {p["iso"]: p for p in json.loads(batch_path.read_text(encoding="utf-8"))}
    seen = set()
    for r in coded:
        iso = r.get("iso")
        tag = f"{coded_path.name}:{iso}"
        if iso not in batch:
            errs.append(f"{tag}: not in batch")
            continue
        if iso in seen:
            errs.append(f"{tag}: coded twice")
        seen.add(iso)
        passages = {p["id"]: p["text"] for p in batch[iso]["passages"]}
        rel = r.get("relevance")
        if rel not in RELEVANCE:
            errs.append(f"{tag}: relevance {rel!r}")
        fr = r.get("framings", [])
        if set(fr) - FRAMINGS:
            errs.append(f"{tag}: unknown framings {set(fr) - FRAMINGS}")
        if rel not in ADDRESSES and fr:
            errs.append(f"{tag}: framings on a {rel} record")
        if rel in ADDRESSES and not fr:
            errs.append(f"{tag}: {rel} record with no framing")
        quotes = r.get("quotes", [])
        qids = set()
        for q in quotes:
            qids.add(q.get("id"))
            errs += check_span(tag, q, passages, texts.get(iso), "quote")
            if words(q.get("text", "")) > 70:
                errs.append(
                    f"{tag}: quote {q.get('id')} is {words(q['text'])} words (>70)"
                )
        lim = {
            "central": (1, 6),
            "substantive": (1, 4),
            "passing": (1, 4),
            "adjacent": (1, 1),
            "none": (0, 0),
        }.get(rel, (0, 9))
        if not lim[0] <= len(quotes) <= lim[1]:
            errs.append(
                f"{tag}: {len(quotes)} quotes for {rel} (want {lim[0]}-{lim[1]})"
            )
        ev = r.get("framing_evidence", {})
        for f in fr:
            ids = ev.get(f) or []
            if not ids:
                errs.append(f"{tag}: framing {f} has no evidence")
            for i in ids:
                if i not in qids:
                    errs.append(f"{tag}: framing {f} cites missing quote {i}")
        for f in set(ev) - set(fr):
            errs.append(f"{tag}: evidence for unassigned framing {f}")
        cids = set()
        for c in r.get("commitments", []):
            if c.get("id") in cids:
                errs.append(f"{tag}: duplicate commitment id {c.get('id')}")
            cids.add(c.get("id"))
            errs += check_span(tag, c, passages, texts.get(iso), "commitment")
            if c.get("type") not in CTYPES:
                errs.append(f"{tag}: commitment {c.get('id')} type {c.get('type')!r}")
            if c.get("theme") not in THEMES:
                errs.append(f"{tag}: commitment {c.get('id')} theme {c.get('theme')!r}")
            if words(c.get("text", "")) > 90:
                errs.append(
                    f"{tag}: commitment {c.get('id')} is {words(c['text'])} words (>90)"
                )
        if rel in ("adjacent", "none") and r.get("commitments"):
            errs.append(f"{tag}: commitments on a {rel} record")
        summ = r.get("summary", "")
        if rel == "none" and summ:
            errs.append(f"{tag}: summary on a none record")
        if rel != "none" and not summ:
            errs.append(f"{tag}: empty summary")
        if words(summ) > 45:
            errs.append(f"{tag}: summary is {words(summ)} words (>45)")
        if not r.get("relevance_reason"):
            errs.append(f"{tag}: no relevance_reason")
        if not isinstance(r.get("attributed_to", []), list):
            errs.append(f"{tag}: attributed_to must be a list")
    for iso in set(batch) - seen:
        errs.append(f"{coded_path.name}:{iso}: in batch but not coded")
    return errs


def check_span(tag, item, passages, full, kind) -> list[str]:
    errs = []
    t = item.get("text", "")
    pid = item.get("passage")
    if not t.strip():
        return [f"{tag}: empty {kind} {item.get('id')}"]
    if pid == "full":
        # a quote taken from outside the extracted passages (review stage): must be verbatim in the statement
        if full is None:
            return [f"{tag}: {kind} {item.get('id')} cites the full statement but UNGA_DB is not set"]
        if norm(t) not in full:
            errs.append(f"{tag}: {kind} {item.get('id')} is not verbatim in the statement: {t[:90]!r}")
        return errs
    if pid not in passages:
        return [f"{tag}: {kind} {item.get('id')} names missing passage {pid}"]
    if norm(t) not in norm(passages[pid]):
        errs.append(f"{tag}: {kind} {item.get('id')} is not verbatim in {pid}: {t[:90]!r}")
    if full is not None and norm(t) not in full:
        errs.append(f"{tag}: {kind} {item.get('id')} is not verbatim in the statement")
    return errs


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("coded", nargs="?")
    ap.add_argument("--batch")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--dir", default=str(ROOT / "coding" / "coded"))
    a = ap.parse_args()
    texts = corpus_texts()
    pairs = []
    if a.all:
        for b in sorted((ROOT / "coding" / "batches").glob("batch-*.json")):
            pairs.append((Path(a.dir) / b.name, b))
    else:
        c = Path(a.coded)
        pairs.append(
            (c, Path(a.batch) if a.batch else ROOT / "coding" / "batches" / c.name)
        )
    total = []
    for c, b in pairs:
        if not c.exists():
            total.append(f"{c}: missing")
            continue
        e = verify(c, b, texts)
        total += e
        n = len(json.loads(c.read_text(encoding="utf-8")))
        print(
            f"{c.name}: {n} records, {len(e)} problems{' (statement check ON)' if texts else ' (statement check OFF: set UNGA_DB)'}"
        )
    for e in total:
        print("  " + e)
    return 1 if total else 0


if __name__ == "__main__":
    sys.exit(main())
