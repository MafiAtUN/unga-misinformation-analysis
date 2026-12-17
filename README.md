# The Integrity Record

**Status: BUILT.** A static site that reads every UN General Debate statement from 1946 to
2026 for the language of misinformation, disinformation, hate speech and information
integrity, and reads the 81st session (2026) in full.

**Live site:** https://mafiatun.github.io/unga-misinformation-analysis/

It answers two questions:

1. Which delegations raised information integrity in their General Debate statements, and how
   did they frame it?
2. What pledges, commitments and calls did they make?

The aim is to show how much weight each delegation gives the subject. That can inform
proposals, but it measures **salience, not need**: a country that never mentions
disinformation may still be badly affected by it.

> An independent analysis. It is not an official United Nations publication.

## Pages

| Page | What it shows |
|---|---|
| Overview | The main findings, each figure computed from the published data |
| Atlas | A world map by year or by a range of years, for any term or group of terms |
| Eighty years | The time series: each term's history and regional shares, and the first time each word was used in a statement |
| 81st session | All 194 statements, read and coded: how relevant each was, how it framed the subject, and the passages quoted |
| Commitments | The record of pledges, actions and calls, plus a grid placing each delegation's 2026 reading against its last ten sessions |
| Countries | A profile for each of the 200 delegations in the corpus |
| Explorer | Keyword-in-context search over every match, downloadable |
| Method | How the figures were produced, what was checked, and what the data cannot tell you |

## How the figures were made

**Counting (all 81 sessions).** There are 34 regular-expression terms in six families
(`pipeline/terms.py`). Twelve are the commissioned list. The others were found by
collocation analysis (`pipeline/discover.py`) or kept as historical precursors, such as
"propaganda" and the "new information order". Matching ignores case and uses word
boundaries. Multi-word terms allow line breaks between their words: at the 81st session,
requiring a literal space found "hate speech" in 2 statements instead of 5. Candidate terms
that were measured and then left out ("foreign interference", "false claims", "incitement
to violence") are listed on the Method page, with every sampled context labelled.

**Reading (81st session).** Counting keywords misses statements that discuss the subject in
other words. Germany's 2026 statement treats it substantively without using any of the
terms. So a wide net of passages (`pipeline/passages.py`) was coded against a written
codebook (`coding/codebook.md`). Each statement was rated for relevance and framing, and its
commitments were recorded. Reading found 47 statements that address the subject; keywords
alone find 31.

**Who did the reading.** The coding was done by an AI model (Claude, by Anthropic): four
coders, then four independent reviewers who saw each full statement, then one pass to make
decisions consistent across batches (`coding/review/harmonise.json`). Every quotation and
commitment is checked mechanically to be a verbatim span of the statement
(`pipeline/verify_coding.py`). A verbatim check proves a quotation is real. It does not
prove the judgement about it is right. Before the results are used to target funding, a
person should spot-check the coding. The coders' and reviewers' reasoning for every record
is in the `notes` and `review` fields of `docs/data/s81_coding.json`. The notes on 25
records flag a close call; those are the place to start.

## Data

| Sessions | Source |
|---|---|
| 1–80 (1946–2025) | [UN General Debate Corpus](https://doi.org/10.7910/DVN/0TJX8Y), Baturo, Dasandi and Mikhaylov |
| 81 (2026) | [gadebate.un.org](https://gadebate.un.org/en/81), captured during the debate |

The 81st-session texts come from three sources: the delegation's official English PDF (115),
a machine translation of a PDF in another language (50), and the UN's English transcript of
the speech (29). The source affects keyword counts, so the site's claims about 2026 are
checked within the statements published in the delegation's own English.

The corpus itself is **not** in this repository. `docs/data/` holds only what the site
derives from it: counts, keyword-in-context snippets, the coding, and CSV downloads in
`docs/data/downloads/`. `reference/aggregates.csv` holds the UN M49 country groupings.

## Reproduce

Python 3.11, `duckdb` and `pytest`. Always point the scripts at a **copy** of the corpus
database: they open it read-only, but a running application may hold a lock on the original.

```bash
export UNGA_DB=/path/to/copy/of/unga_vector.db

python pipeline/extract.py --db "$UNGA_DB"          # counts, snippets, roster -> docs/data/
python pipeline/passages.py --db "$UNGA_DB" --batches 4   # reading packs -> coding/batches/
#   coding: coding/coded/batch-N.json, written against coding/codebook.md
python pipeline/review_packs.py 1 2 3 4             # review packs -> coding/review/pack-N.json
#   review: coding/review/final-N.json + log-N.json
python pipeline/build_coding.py                     # merge + harmonise -> docs/data/s81_coding.json
python pipeline/verify_coding.py --all --dir coding/final
python pipeline/discover.py --db "$UNGA_DB"         # collocations + rejected candidates
python pipeline/verify_all.py                       # every check -> docs/data/verification.json
python pipeline/build_site.py                       # site_src/ -> docs/*.html
```

Pages are served from `docs/` on `main`. To preview: `python -m http.server -d docs`.

## Verification

`pipeline/verify_all.py` runs:

- the test suite: matching rules, reconciliation with the corpus, and every number written
  into the page copy (`tests/`);
- the verbatim check on every quotation;
- a coverage check: all 194 statements of the 81st session have a record;
- a tamper test: four published data files are altered one at a time, the suite must fail
  each time, and each file is restored afterwards.

It refuses to publish if the corpus is missing or if any test is skipped, because a skipped
check reads as a clean pass that never ran. The latest result is in
`docs/data/verification.json` and on the Method page.

## Third-party code

`docs/assets/vendor/` holds d3 7.9.2, topojson-client and the world-atlas 50m country
shapes, each with its licence file. `docs/assets/fonts/` holds Newsreader, Schibsted Grotesk
and JetBrains Mono, under the SIL Open Font License (`LICENSE-OFL.txt`).
