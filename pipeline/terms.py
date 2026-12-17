"""The vocabulary this analysis counts. Single source of truth for every number on the site.

Every pattern is applied case-insensitively with ASCII word boundaries, both in DuckDB
(RE2, prefixed ``(?i)``) and in Python (``re.IGNORECASE | re.ASCII``). Multi-word terms
use ``\\s+`` between words, never a literal space: PDF-extracted statements break lines
inside phrases, and a literal space silently missed "false\\nnarrative" (measured:
"hate speech" at the 81st session goes from 2 statements to 5 once line breaks are
allowed).

Each term records whether it came from the commissioning list (``user=True``) or was
added after measurement, and why. Patterns that were narrowed say what they exclude
and the evidence for excluding it -- see ``NOTES``.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Term:
    id: str
    label: str
    family: str
    pattern: str
    user: bool = False
    requested_as: str | None = None  # the exact wording on the commissioning list
    note: str = ""

    @property
    def duck(self) -> str:
        return "(?i)" + self.pattern

    @property
    def rx(self) -> re.Pattern:
        return re.compile(self.pattern, re.IGNORECASE | re.ASCII)


FAMILIES = {
    "core": {
        "label": "The commissioned list",
        "short": "Commissioned terms",
        "blurb": "The twelve terms supplied for this analysis, applied as written except where "
        "a bare word had to be narrowed to keep its meaning (see notes).",
    },
    "related": {
        "label": "Related vocabulary",
        "short": "Related terms",
        "blurb": "Terms found by measuring which phrases cluster around the commissioned list in "
        "speeches since 2015, plus established synonyms; each one checked in context.",
    },
    "precursor": {
        "label": "Precursor vocabulary: propaganda and the information order",
        "short": "Precursors",
        "blurb": "How the Assembly argued about information before 'disinformation' was common: "
        "war propaganda (1940s-60s) and the New World Information and Communication "
        "Order (1970s-80s). Kept separate so the Cold War does not swamp the modern series.",
    },
    "security": {
        "label": "Sovereignty framing: international information security",
        "short": "Information security",
        "blurb": "A distinct, state-security framing of information, carried almost entirely by "
        "the Russian Federation since 1998. Counted separately because it frames the "
        "same territory as a question of state control, not of integrity.",
    },
    "response": {
        "label": "Responses: media freedom, literacy and frameworks",
        "short": "Responses",
        "blurb": "What states put forward against information disorder: a free and independent "
        "press, the safety of journalists, media and digital literacy, fact-checking and "
        "the Global Digital Compact.",
    },
    "context": {
        "label": "The medium: social media and platforms",
        "short": "Platforms",
        "blurb": "References to social media and digital platforms. Not a measure of concern on "
        "its own, but the channel most modern statements say disinformation travels through.",
    },
}

INDEX_FAMILIES = ("core", "related")  # the "expanded" headline series

TERMS: list[Term] = [
    # ---------------------------------------------------------------- commissioned list
    Term(
        "misinformation",
        "Misinformation",
        "core",
        r"\bmis-?\s*informations?\b",
        True,
        "misinformation",
    ),
    Term(
        "disinformation",
        "Disinformation",
        "core",
        r"\bdis-?\s*informations?\b",
        True,
        "disinformation",
    ),
    Term(
        "malinformation",
        "Malinformation",
        "core",
        r"\bmal-?\s*informations?\b",
        True,
        "malinformation",
        "No General Debate statement has ever used it (0 of 11,335).",
    ),
    Term(
        "hate_speech",
        "Hate speech",
        "core",
        r"\bhate\s*-?\s*speech(es)?\b",
        True,
        "hate speech",
    ),
    Term(
        "information_integrity",
        "Information integrity",
        "core",
        r"\binformation\s+integrity\b",
        True,
        "information integrity",
    ),
    Term(
        "information_threat",
        "Information threat",
        "core",
        r"\binformation(al)?\s+threats?\b",
        True,
        "information threat",
    ),
    Term(
        "information_risk",
        "Information risk",
        "core",
        r"\binformation(al)?\s+risks?\b",
        True,
        "information risk",
        "No General Debate statement has ever used it.",
    ),
    Term("fake_news", "Fake news", "core", r"\bfake\s*-?\s*news\b", True, "fake news"),
    Term(
        "false_information",
        "False information, narratives, news...",
        "core",
        r"\bfalse\s+(information|news|narratives?|propaganda|rumou?rs?|stories|story|reports?|content|messages?|facts?)\b",
        True,
        "false",
        "Bare 'false' matches 799 speeches and is mostly rhetorical. At the 81st session 4 of its 7 uses "
         "were ('a false choice', 'a false pretext', 'a false dilemma', 'that would be false'). "
         "Counted only when it qualifies an information noun. 'False claims/accusations/allegations' "
         "were tested and left out: in a 24-use sample since 1990 about one in five concerned "
         "information, the rest territorial or legal disputes. The 81st-session reading still "
         "catches them (Cuba, Sudan).",
    ),
    Term(
        "falsified",
        "Falsified history, facts or quotes",
        "core",
        r"\bfalsif\w*\s+(\w+\s+){0,3}?(history|historical|facts?|truth|information|news|quotes?|reality|narratives?)\b"
        r"|\b(history|truth|facts|information|reality)\s+(\w+\s+){0,3}?falsif\w*",
        True,
        "falsified",
        "'Falsified/falsification' also means election fraud and religious corruption in this corpus. "
        "Counted only within four words of history, facts, truth, information, news, quotes or reality.",
    ),
    Term(
        "harmful_narratives",
        "Harmful narratives",
        "core",
        r"\bharmful\s+narratives?\b",
        True,
        "harmful narratives",
        "No General Debate statement has ever used it.",
    ),
    Term(
        "harmful_information",
        "Harmful information",
        "core",
        r"\bharmful\s+information\b",
        True,
        "harmful information",
        "No General Debate statement has ever used it.",
    ),
    # ---------------------------------------------------------------- related (found by measurement)
    Term("deepfakes", "Deepfakes", "related", r"\bdeep\s*-?\s*fakes?\b"),
    Term("infodemic", "Infodemic", "related", r"\binfodemics?\b"),
    Term(
        "conspiracy_theories",
        "Conspiracy theories",
        "related",
        r"\bconspiracy\s+theor(y|ies|ists?)\b",
    ),
    Term("post_truth", "Post-truth", "related", r"\bpost\s*-?\s*truth\b"),
    Term(
        "misleading_information",
        "Misleading or fabricated information",
        "related",
        r"\bmisleading\s+(information|narratives?|news|content|claims?|propaganda)\b"
        r"|\bfabricat(ed|ion|ions)\s+(information|news|stories|narratives?|evidence|content)\b",
    ),
    Term(
        "information_manipulation",
        "Information manipulation",
        "related",
        r"\b(information\s+manipulation|manipulation\s+of\s+information|manipulated\s+information)\b",
    ),
    Term(
        "information_warfare",
        "Information warfare and operations",
        "related",
        r"\binformation(al)?\s+(warfare|wars?|operations?)\b",
        note="The UK's 2026 statement survives only as a UN transcript reading 'this information "
        "warfare' -- very probably 'disinformation warfare' misheard. It is still caught here.",
    ),
    Term(
        "hybrid_threats",
        "Hybrid threats, cognitive warfare",
        "related",
        r"\b(hybrid\s+(threats?|warfare|attacks?)|cognitive\s+warfare)\b",
    ),
    Term(
        "information_ecosystem",
        "Information ecosystem or space",
        "related",
        r"\binformation(al)?\s+(eco-?\s*systems?|environments?|spaces?|pollution)\b",
    ),
    Term(
        "online_hate",
        "Online hate, hateful or harmful content",
        "related",
        r"\b(online\s+hate|hate\s+online|hateful\s+(content|rhetoric|narratives?|messages?|speech)|harmful\s+content)\b",
    ),
    Term(
        "incitement_hatred",
        "Incitement to hatred",
        "related",
        r"\bincit\w*\s+(to\s+)?((racial|religious|ethnic|national)\s+)?(hatred|hate)\b",
        note="The legal formulation of hate speech (ICCPR art. 20(2)). 'Incitement to violence' "
        "is deliberately not included: it is used far more broadly.",
    ),
    Term(
        "election_interference",
        "Election interference",
        "related",
        r"\binterfer\w*\s+in\s+(\w+\s+){0,2}?elections?\b|\belections?\s+interference\b|\belectoral\s+interference\b",
    ),
    # ---------------------------------------------------------------- precursors
    Term("propaganda", "Propaganda", "precursor", r"\bpropaganda\b"),
    Term(
        "information_order",
        "New World Information and Communication Order",
        "precursor",
        r"\bnew\s+(world|international)\s+(information(al)?|communications?)(\s+and\s+communications?)?\s+order\b"
        r"|\binformation\s+(and\s+communications?\s+)?order\b",
    ),
    # ---------------------------------------------------------------- security framing
    Term(
        "information_security",
        "International information security",
        "security",
        r"\binformation\s+security\b",
    ),
    # ---------------------------------------------------------------- responses
    Term(
        "press_freedom",
        "Press freedom, independent media",
        "response",
        r"\b(freedom\s+of\s+the\s+(press|media)|press\s+freedom|media\s+freedom|free\s+press|free\s+media"
        r"|independent\s+(media|journalism|press)|pluralistic\s+media)\b",
    ),
    Term("journalists", "Journalists", "response", r"\bjournalists?\b"),
    Term(
        "media_literacy",
        "Media, digital and information literacy",
        "response",
        r"\b(media|digital|information|news)\s+literacy\b",
    ),
    Term(
        "fact_checking",
        "Fact-checking",
        "response",
        r"\bfact\s*-?\s*check(ing|ers?|ed)?\b",
    ),
    Term(
        "global_digital_compact",
        "Global Digital Compact",
        "response",
        r"\bglobal\s+digital\s+compact\b",
    ),
    Term(
        "global_principles",
        "UN Global Principles for Information Integrity",
        "response",
        r"\bglobal\s+principles\s+(for|on)\s+information\s+integrity\b",
        note="Launched by the Secretary-General in June 2024. No statement has named it.",
    ),
    # ---------------------------------------------------------------- medium
    Term(
        "platforms",
        "Social media and digital platforms",
        "context",
        r"\b(social\s+(media|networks?)|(digital|online|social\s+media)\s+platforms?|tech(nology)?\s+(companies|giants|platforms))\b",
    ),
]

BY_ID = {t.id: t for t in TERMS}
assert len(BY_ID) == len(TERMS), "duplicate term id"
assert all(t.family in FAMILIES for t in TERMS)

# Measured, recorded so the site can show them. Raw counts over all 11,335 speeches.
NOTES = {
    "false_raw_speeches": 799,
    "false_raw_s81": 7,
    "false_raw_s81_informational": 3,  # Marshall Islands, Cuba, Sudan -- read, not matched
}


def count(term: Term, text: str) -> int:
    return sum(1 for _ in term.rx.finditer(text))
