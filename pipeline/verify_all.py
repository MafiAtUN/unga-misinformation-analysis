"""Run every check and publish the result as docs/data/verification.json for the Method page.

    UNGA_DB=<copy of unga_vector.db> python pipeline/verify_all.py

Refuses to publish without the corpus: the reconciliation tests skip without it, and a
result with skipped checks would read as a clean pass that never ran.

It also repeats the tamper test on every run, so the Method page's sentence about it
stays true: four of the published data files are each altered in a way the tests should notice, the
suite is run, and the file is restored (in a `finally`, from a copy made first).
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "docs" / "data"
PY = sys.executable

GROUPS = {
    "test_terms": (
        "Matching rules",
        "Every pattern catches the phrases it should and none of the traps, such as “a false choice” or “propagandist”.",
    ),
    "test_data": (
        "Data reconciles with the corpus",
        "Two engines (DuckDB and Python) count every term in every statement identically, and every year, country and mention total adds up.",
    ),
    "test_claims": (
        "Numbers in the page copy",
        "Every number written into a sentence on this site is re-derived from the data, and the 81st-session coding verifies.",
    ),
}


def pytest(junit: Path, *paths: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [
            PY,
            "-m",
            "pytest",
            "-q",
            "-p",
            "no:cacheprovider",
            f"--junitxml={junit}",
            *paths,
        ],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )


def junit_counts(junit: Path) -> dict[str, dict[str, int]]:
    out: dict[str, dict[str, int]] = {}
    for tc in ET.parse(junit).getroot().iter("testcase"):
        mod = tc.get("classname", "").split(".")[-1]
        d = out.setdefault(mod, {"total": 0, "passed": 0, "failed": 0, "skipped": 0})
        d["total"] += 1
        if tc.find("failure") is not None or tc.find("error") is not None:
            d["failed"] += 1
        elif tc.find("skipped") is not None:
            d["skipped"] += 1
        else:
            d["passed"] += 1
    return out


def tamper(junit: Path) -> tuple[int, int, list[str]]:
    """Alter each data file once; count how many alterations the suite catches."""

    def bump_hit(d):
        d[0][5] = {k: v + 1 for k, v in d[0][5].items()}

    def halve_2023(d):
        d["2023"]["expanded"] //= 2

    def demote_germany(d):
        for r in d["records"]:
            if r["iso"] == "DEU":
                r["relevance"] = "none"

    def drop_kwic_row(d):
        d["rows"].pop(0)

    cases = [
        ("hits.json", bump_hit, "one mention count in one statement"),
        ("years.json", halve_2023, "the 2023 count of statements using the vocabulary"),
        ("s81_coding.json", demote_germany, "one delegation’s 81st-session reading"),
        ("kwic.json", drop_kwic_row, "one mention removed from the search index"),
    ]
    caught, notes = 0, []
    with tempfile.TemporaryDirectory() as tmp:
        for fname, fn, what in cases:
            src, bak = DATA / fname, Path(tmp) / fname
            shutil.copy2(src, bak)
            try:
                d = json.loads(src.read_text(encoding="utf-8"))
                fn(d)
                src.write_text(json.dumps(d), encoding="utf-8")
                pytest(junit, "tests")
                failed = sum(v["failed"] for v in junit_counts(junit).values())
            finally:
                shutil.copy2(bak, src)
            caught += failed > 0
            notes.append(f"{what}: {failed} test{'' if failed == 1 else 's'} failed")
    return caught, len(cases), notes


def main() -> int:
    db = os.environ.get("UNGA_DB")
    if not db or not Path(db).exists():
        print(
            "UNGA_DB must point to a copy of the corpus; refusing to publish a partial result."
        )
        return 2
    with tempfile.TemporaryDirectory() as tmp:
        junit = Path(tmp) / "junit.xml"
        run = pytest(junit, "tests")
        counts = junit_counts(junit)
        skipped = sum(v["skipped"] for v in counts.values())
        if skipped:
            print(run.stdout[-3000:])
            print(f"{skipped} tests skipped; refusing to publish.")
            return 2
        checks = []
        for mod, (name, proves) in GROUPS.items():
            c = counts.get(mod, {"total": 0, "passed": 0, "failed": 0})
            checks.append(
                {
                    "name": name,
                    "proves": proves,
                    "ok": c["total"] > 0 and c["failed"] == 0,
                    "detail": f"{c['passed']} of {c['total']} tests",
                }
            )

        vc = subprocess.run(
            [
                PY,
                str(ROOT / "pipeline" / "verify_coding.py"),
                "--all",
                "--dir",
                str(ROOT / "coding" / "final"),
            ],
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
        coding = json.loads((DATA / "s81_coding.json").read_text(encoding="utf-8"))
        nq = sum(len(r["quotes"]) + len(r["commitments"]) for r in coding["records"])
        checks.append(
            {
                "name": "Every quotation is verbatim",
                "proves": f"All {nq} quotations and commitments on the 81st-session pages are exact spans of the statement they quote, and every code is one the codebook defines.",
                "ok": vc.returncode == 0,
                "detail": "0 problems"
                if vc.returncode == 0
                else vc.stdout.strip().splitlines()[-1],
            }
        )
        roster = json.loads((DATA / "s81_roster.json").read_text(encoding="utf-8"))
        cov_ok = {r["iso"] for r in roster} == {
            r["iso"] for r in coding["records"]
        } and all(
            r["review"]["verdict"] in {"confirmed", "revised"}
            for r in coding["records"]
            if r["in_net"]
        )
        checks.append(
            {
                "name": "Every 81st-session statement is accounted for",
                "proves": f"All {len(roster)} statements have a record, and every record coded from a candidate passage was independently reviewed.",
                "ok": cov_ok,
                "detail": f"{len(coding['records'])} of {len(roster)}",
            }
        )

        caught, ncase, notes = tamper(junit)
        checks.append(
            {
                "name": "The tests fail when the data is wrong",
                "proves": f"{len(notes)} published data files were each altered once and the suite run again: "
                + "; ".join(notes)
                + ". Files restored afterwards.",
                "ok": caught == ncase,
                "detail": f"{caught} of {ncase} alterations caught",
            }
        )

    # the restored data must pass again, or the tamper step damaged something
    with tempfile.TemporaryDirectory() as tmp:
        again = pytest(Path(tmp) / "j.xml", "tests")
        if again.returncode != 0:
            print(again.stdout[-3000:])
            print(
                "Suite fails after restoring the tampered files; refusing to publish."
            )
            return 1

    total = sum(v["total"] for v in counts.values())
    passed = sum(v["passed"] for v in counts.values())
    out = {
        "run_at": datetime.now(timezone.utc).strftime("%-d %B %Y"),
        "total": total,
        "passed": passed,
        "checks": checks,
    }
    (DATA / "verification.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8"
    )
    for c in checks:
        print(f"{'PASS' if c['ok'] else 'FAIL'}  {c['name']}: {c['detail']}")
    print(f"{passed} of {total} tests passed")
    return 0 if all(c["ok"] for c in checks) and passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
