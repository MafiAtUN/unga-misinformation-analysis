"""Every number typed into the page copy, re-derived from the published data.

The charts compute their own labels, so they cannot drift. A sentence written into a page
can: it stays true until the data changes, and then it is a confident wrong statement.
Each test below pins one such sentence. It asserts the sentence is still on the page, and
that the data still says what the sentence says. Change either and the test fails.
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import terms as T  # noqa: E402

DATA = ROOT / "docs" / "data"
PAGES = ROOT / "site_src" / "pages"
DB = os.environ.get("UNGA_DB")
ADDRESSES = {"central", "substantive", "passing"}


def load(name):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


def page(name):
    return (PAGES / f"{name}.html").read_text(encoding="utf-8")


def uses(terms: dict | None) -> bool:
    return any(T.BY_ID[k].family in T.INDEX_FAMILIES for k in (terms or {}))


def region_shares(y: int) -> dict[str, float]:
    out = {}
    for cont in ("Africa", "Americas", "Asia", "Europe", "Oceania"):
        n = tot = 0
        for c in load("countries").values():
            row = c["years"].get(str(y))
            if c["continent"] != cont or not row:
                continue
            tot += 1
            n += uses(row[1] if len(row) > 1 else None)
        out[cont] = n / tot if tot else 0.0
    return out


def leader(y: int) -> str:
    s = region_shares(y)
    top = max(s.values())
    leaders = [k for k, v in s.items() if v == top]
    assert len(leaders) == 1, f"{y}: tie between {leaders}, the caption names one"
    return leaders[0]


# ------------------------------------------------------------------ overview
def test_2023_one_in_five_and_the_peak():
    assert "By 2023 one in five used the modern vocabulary" in page("index")
    yrs = load("years")
    share = {int(y): d["expanded"] / d["speeches"] for y, d in yrs.items()}
    assert 0.175 <= share[2023] < 0.225, share[2023]
    assert max(share, key=share.get) == 2023


def test_the_81st_session_has_194_statements():
    assert "194 statements, <em>one square each</em>" in page("index")
    assert load("meta")["s81"]["statements"] == 194
    assert len(load("s81_coding")["records"]) == 194


# ------------------------------------------------------------------ timeline
def test_regional_leaders_caption():
    cap = "Asia led in 2012 and 2017, Europe every year from 2018 to 2023, and the Americas in 2024 and 2025. In 2026 Europe led again, and Africa fell from 19% to 6%."
    assert cap in page("timeline")
    assert leader(2012) == "Asia" and leader(2017) == "Asia"
    assert all(leader(y) == "Europe" for y in range(2018, 2024))
    assert leader(2024) == "Americas" and leader(2025) == "Americas"
    assert leader(2026) == "Europe"
    assert round(100 * region_shares(2025)["Africa"]) == 19
    assert round(100 * region_shares(2026)["Africa"]) == 6


def test_africa_fall_within_own_english_texts():
    assert "4 used the vocabulary in 2025 and none in 2026" in page("timeline")
    countries = load("countries")
    own = [
        r
        for r in load("s81_roster")
        if r["source"] == "en_pdf" and countries[r["iso"]]["continent"] == "Africa"
    ]
    y25 = [r for r in own if "2025" in countries[r["iso"]]["years"]]
    used25 = sum(uses((countries[r["iso"]]["years"]["2025"] + [None])[1]) for r in y25)
    used26 = sum(uses(r["terms"]) for r in own)
    assert (used25, used26) == (4, 0)


# ------------------------------------------------------------------ session 81
def test_germany_is_the_example_keywords_miss():
    s = page("session81")
    assert "information that appears real but is, in fact, fake" in s
    deu = next(r for r in load("s81_coding")["records"] if r["iso"] == "DEU")
    assert deu["relevance"] in ADDRESSES
    assert not uses(deu["keyword_terms"]), (
        "Germany is quoted as found by reading, not by keyword"
    )
    assert any(
        "information that appears real but is, in fact, fake" in q["text"]
        for q in deu["quotes"]
    )


def test_reading_finds_more_than_keywords():
    st = load("s81_coding")["stats"]
    assert st["addressed"] > st["keyword_expanded"]
    recs = load("s81_coding")["records"]
    assert st["addressed"] == sum(r["relevance"] in ADDRESSES for r in recs)
    assert st["keyword_expanded"] == sum(uses(r["keyword_terms"]) for r in recs)


def test_method_says_four_coders_and_four_reviewers():
    assert "Four AI coders" in (ROOT / "docs/assets/js/method.js").read_text()
    assert len(list((ROOT / "coding" / "batches").glob("batch-*.json"))) == 4
    assert len(list((ROOT / "coding" / "review").glob("final-*.json"))) == 4
    assert len(list((ROOT / "coding" / "review").glob("log-*.json"))) == 4


def test_no_page_claims_human_coding():
    for p in PAGES.glob("*.html"):
        s = p.read_text(encoding="utf-8").lower()
        for phrase in ("by hand", "human coder", "hand-coded", "people-grade"):
            assert phrase not in s, (
                f"{p.name}: '{phrase}' — the coding was done by AI models"
            )


# ------------------------------------------------------------------ method
def test_every_rejected_candidate_sample_was_read():
    for cid, c in load("discovery")["candidates"].items():
        missing = [
            f"{r['country']} {r['year']}" for r in c["sample"] if r["label"] is None
        ]
        assert not missing, f"{cid}: sample rows not labelled: {missing}"


def test_foreign_interference_sample_is_all_sovereignty():
    c = load("discovery")["candidates"]["foreign_interference"]
    assert {r["label"] for r in c["sample"]} == {"sovereignty"}


def test_hate_speech_line_breaks_claim():
    """'a literal space … was the difference between 2 statements and 5' at the 81st session."""
    assert "the difference between 2 statements and 5" in page("method")
    if not DB or not Path(DB).exists():
        pytest.skip("UNGA_DB not set")
    import duckdb

    con = duckdb.connect(DB, read_only=True)
    texts = [
        t
        for (t,) in con.execute(
            "SELECT speech_text FROM speeches WHERE year = 2026"
        ).fetchall()
    ]
    literal = sum(bool(re.search(r"\bhate speech\b", t, re.I | re.A)) for t in texts)
    flexible = sum(bool(T.BY_ID["hate_speech"].rx.search(t)) for t in texts)
    assert (literal, flexible) == (2, 5)


# ------------------------------------------------------------------ coding
def test_published_coding_verifies():
    # Reviewers quoted from the full statement, which only the corpus can confirm; the
    # verifier rightly refuses those quotes without it, so this needs UNGA_DB.
    if not DB or not Path(DB).exists():
        pytest.skip("UNGA_DB not set")
    env = dict(os.environ)
    r = subprocess.run(
        [
            sys.executable,
            str(ROOT / "pipeline" / "verify_coding.py"),
            "--all",
            "--dir",
            str(ROOT / "coding" / "final"),
        ],
        capture_output=True,
        text=True,
        env=env,
    )
    assert r.returncode == 0, r.stdout + r.stderr


def test_every_coded_record_was_reviewed():
    for r in load("s81_coding")["records"]:
        if r["in_net"]:
            assert r["review"]["verdict"] in {"confirmed", "revised"}, (
                r["iso"],
                r["review"]["verdict"],
            )


def test_soviet_era_names_match_the_texts():
    # core.js names the delegation that spoke, not the code the corpus files it under.
    # The switch years must be where the texts themselves change name.
    if not DB:
        pytest.skip("UNGA_DB not set")
    import duckdb

    js = (ROOT / "docs" / "assets" / "js" / "core.js").read_text(encoding="utf-8")
    former = {iso: int(y) for iso, y in re.findall(r"(\w{3}): \[(\d{4}), '", js)}
    assert former == {"RUS": 1991, "UKR": 1990, "BLR": 1990}

    old = {"RUS": r"Soviet Union|USSR", "UKR": r"Ukrainian (SSR|Soviet)", "BLR": r"Byelorussian"}
    new = {"RUS": r"Russian Federation", "UKR": r"\bUkraine\b", "BLR": r"\bBelarus\b"}
    con = duckdb.connect(DB, read_only=True)
    try:
        for iso, last in former.items():
            text = lambda y: con.execute(  # noqa: E731
                "SELECT speech_text FROM speeches WHERE country_code = ? AND year = ?", [iso, y]
            ).fetchone()[0]
            assert re.search(old[iso], text(last)), f"{iso} {last} should still speak as the former state"
            after = text(last + 1)
            assert re.search(new[iso], after), f"{iso} {last + 1} should speak under its present name"
            if iso != "RUS":  # the Russian Federation's 1992 text still recalls the USSR
                assert not re.search(old[iso], after), f"{iso} {last + 1} still uses the former name"
    finally:
        con.close()
