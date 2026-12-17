"""Unit traps for the vocabulary. Each case is a real sentence shape found in the corpus."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import terms as T  # noqa: E402


def hits(term_id, text):
    return T.count(T.BY_ID[term_id], text)


@pytest.mark.parametrize(
    "term_id,text,expected",
    [
        # line breaks inside phrases (PDF extraction) must still match
        ("hate_speech", "we condemn hate\nspeech in all its forms", 1),
        ("false_information", "pressure to accept a false\nnarrative", 1),
        ("information_integrity", "information\n integrity", 1),
        # hyphenation and spacing variants
        ("disinformation", "dis-information campaigns", 1),
        ("disinformation", "Disinformation and misinformation", 1),
        ("misinformation", "MIS-INFORMATION", 1),
        ("fake_news", "fake-news", 1),
        ("deepfakes", "deep fakes and deepfake audio", 2),
        # bare 'false' is NOT counted: these are the rhetorical uses that dominate the corpus
        (
            "false_information",
            "We reject the false choice between development and climate action",
            0,
        ),
        ("false_information", "faced external aggression under a false pretext", 0),
        ("false_information", "That would be false.", 0),
        ("false_information", "spreading false rumours and false information", 2),
        # 'falsified' only when it is about history, facts or information
        ("falsified", "the consistent falsification of elections", 0),
        ("falsified", "a falsification of true religion", 0),
        ("falsified", "History should not be falsified", 1),
        ("falsified", "attempts to falsify the history of the region", 1),
        ("falsified", "the hacking and falsified quotes", 1),
        # 'information' alone is never a hit
        ("information_threat", "access to information", 0),
        ("information_integrity", "integrity of information", 0),
        # incitement: only to hatred
        ("incitement_hatred", "incitement to racial hatred", 1),
        ("incitement_hatred", "incitement to violence", 0),
        # word boundaries
        ("propaganda", "propagandist", 0),
        ("journalists", "journalism", 0),
    ],
)
def test_trap(term_id, text, expected):
    assert hits(term_id, text) == expected


def test_every_commissioned_term_is_present():
    requested = {
        "misinformation",
        "disinformation",
        "malinformation",
        "hate speech",
        "information integrity",
        "information threat",
        "information risk",
        "fake news",
        "false",
        "falsified",
        "harmful narratives",
        "harmful information",
    }
    assert {t.requested_as for t in T.TERMS if t.user} == requested


def test_patterns_are_re2_safe():
    # RE2 has no lookaround and no backreferences; DuckDB would reject them at run time.
    for t in T.TERMS:
        for bad in ("(?=", "(?!", "(?<=", "(?<!", "\\1"):
            assert bad not in t.pattern, (t.id, bad)
