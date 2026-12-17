"""The published data reconciles with the corpus, counted a second way.

Needs the corpus: set UNGA_DB to a COPY of unga_vector.db. Skipped otherwise, so the
site's own checks still run on a machine without it.
"""

import json
import os
import sys
from collections import Counter, defaultdict
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import terms as T  # noqa: E402

DATA = ROOT / "docs" / "data"
DB = os.environ.get("UNGA_DB")


def load(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def con():
    if not DB or not Path(DB).exists():
        pytest.skip("UNGA_DB not set")
    import duckdb

    c = duckdb.connect(DB, read_only=True)
    yield c
    c.close()


def test_duckdb_and_python_agree_on_every_term_and_every_speech(con):
    """Two regex engines (RE2 in DuckDB, Python re) must give the same per-speech counts.

    They differ on word boundaries around non-ASCII bytes; the published numbers come from
    Python, so this is what proves they are not an artefact of one engine.
    """
    hits = load("hits.json")
    py = {
        (sid, k): n for sid, _iso, _y, _s, _w, counts in hits for k, n in counts.items()
    }
    for t in T.TERMS:
        rows = con.execute(
            "SELECT id, len(regexp_extract_all(speech_text, ?)) n FROM speeches "
            "WHERE regexp_matches(speech_text, ?)",
            [t.duck, t.duck],
        ).fetchall()
        duck = {(sid, t.id): n for sid, n in rows}
        mine = {k: v for k, v in py.items() if k[1] == t.id}
        assert duck == mine, (
            f"{t.id}: {len(set(duck.items()) ^ set(mine.items()))} speeches disagree"
        )


def test_year_totals_reconcile_with_the_corpus(con):
    years = load("years.json")
    db = dict(con.execute("SELECT year, count(*) FROM speeches GROUP BY 1").fetchall())
    assert {int(k): v["speeches"] for k, v in years.items()} == db
    assert (
        sum(v["speeches"] for v in years.values())
        == load("meta.json")["corpus"]["speeches"]
    )


def test_year_series_rebuilds_from_per_speech_hits():
    years = load("years.json")
    hits = load("hits.json")
    term_by_year = defaultdict(Counter)
    core_by_year = Counter()
    exp_by_year = Counter()
    for _sid, _iso, y, _s, _w, counts in hits:
        for k in counts:
            term_by_year[y][k] += 1
        fams = {T.BY_ID[k].family for k in counts}
        core_by_year[y] += "core" in fams
        exp_by_year[y] += bool(fams & set(T.INDEX_FAMILIES))
    for y, d in years.items():
        assert d["terms"] == dict(term_by_year[int(y)]), y
        assert d["core"] == core_by_year[int(y)], y
        assert d["expanded"] == exp_by_year[int(y)], y
        assert d["core"] <= d["expanded"] <= d["speeches"], y


def test_country_years_reconcile_with_hits():
    countries = load("countries.json")
    hits = load("hits.json")
    for _sid, iso, y, _s, _w, counts in hits:
        row = countries[iso]["years"][str(y)]
        assert row[1] == counts, (iso, y)
    n_years = sum(len(c["years"]) for c in countries.values())
    assert n_years == load("meta.json")["corpus"]["speeches"]


def test_session_81_roster(con):
    roster = load("s81_roster.json")
    assert (
        len(roster)
        == con.execute("SELECT count(*) FROM speeches WHERE session = 81").fetchone()[0]
    )
    assert len({r["iso"] for r in roster}) == len(roster), (
        "a country appears twice in session 81"
    )
    assert all(
        r["url"] and r["url"].startswith("https://gadebate.un.org/") for r in roster
    )


def test_kwic_has_one_row_per_match():
    kw = load("kwic.json")
    hits = load("hits.json")
    assert len(kw["rows"]) == sum(sum(c.values()) for *_x, c in hits)
    for row in kw["rows"][:: max(1, len(kw["rows"]) // 400)]:
        _i, tid, _l, mid, _r = row
        assert T.count(T.BY_ID[tid], mid) >= 1, (tid, mid)


def test_every_mappable_country_has_an_m49_code():
    countries = load("countries.json")
    missing = [iso for iso, c in countries.items() if not c["m49"]]
    assert sorted(missing) == ["CSK", "DDR", "EU", "YMD", "YUG"]
