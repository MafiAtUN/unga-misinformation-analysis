# Codebook — 81st session, information integrity

Status: **BUILT**. Applied to the 110 statements of the 81st General Debate (2026) that contain
at least one candidate passage (`pipeline/passages.py`). Every coded record is checked
mechanically by `pipeline/verify_coding.py` and then re-read by an independent reviewer.

The two questions the coding answers:

1. Which countries addressed information integrity, and **how** did they address it?
2. What **pledges or commitments** did they make?

"Information integrity" here covers misinformation, disinformation, malinformation, fake news,
hate speech and incitement, propaganda and information warfare, manipulation of information
(including AI-generated or deepfake content), and the health of the information ecosystem —
and the responses to these (media freedom, literacy, platform accountability, frameworks).

---

## 1. Relevance — exactly one

| code | definition |
|---|---|
| `central` | A major theme of the statement: a dedicated paragraph or more, or returned to repeatedly. |
| `substantive` | At least one full sentence that makes a specific point about information integrity — a problem, a cause, a consequence or a response. |
| `passing` | Named only in a list or a clause, without development ("pandemics, disinformation and climate change"). |
| `adjacent` | Related but not information integrity as such: journalists killed in a war, press freedom in general, online scams or cybercrime, social media mentioned for another purpose, a territorial dispute in which another state's claims are called false. |
| `none` | Only false positives ("a false choice", "narrative" in a generic sense, "access to information" about data-sharing between police forces). |

An accusation that another actor **spreads** disinformation, propaganda or smear campaigns is
information integrity (`passing` or higher, framing `targeted`). Calling another state's legal or
territorial claim "false" is `adjacent`.

## 2. Framings — any number, only for `central` / `substantive` / `passing`

Every framing you assign must cite at least one quote in `framing_evidence`.

| code | label | use when the statement treats information disorder as… |
|---|---|---|
| `democracy` | Democracy, elections & public trust | a threat to democratic institutions, elections, social trust, public debate |
| `conflict_security` | Conflict, war & security | information warfare, hybrid threats, propaganda in armed conflict, state-backed campaigns as a security threat |
| `ai_tech` | AI & emerging technology | driven or amplified by AI, deepfakes, algorithms, synthetic content |
| `hate_cohesion` | Hate speech & social cohesion | hate speech, racism, xenophobia, religious hatred, extremism, incitement, polarisation |
| `platforms_governance` | Platforms & digital governance | a matter for platform accountability, regulation of online space, the Global Digital Compact |
| `un_multilateralism` | The UN & multilateralism | aimed at the UN, peacekeepers or humanitarians; eroding trust in multilateralism; UN initiatives |
| `health_climate_science` | Health, climate & science | infodemic, health or vaccine misinformation, climate disinformation, attacks on science |
| `targeted` | Target of campaigns | something the country says it is itself the target of |
| `media_freedom` | Media freedom & journalism | to be answered with press freedom, independent media, safety of journalists |
| `literacy_resilience` | Literacy, education & resilience | to be answered with media/digital literacy, critical thinking, education, societal resilience |
| `sovereignty` | Sovereignty & non-interference | a question of "information security", foreign interference in internal affairs, narrative dominance by powerful states |
| `development_divide` | Development & the digital divide | linked to unequal capacity, the Global South's access and voice, need for support |

## 3. Quotes — 1 to 6 for `central`, 1 to 4 for `substantive`/`passing`, 1 for `adjacent`, 0 for `none`

* **Verbatim.** Copy a contiguous span of the passage text exactly — same spelling, same
  punctuation, same typos. No ellipses, no brackets, no edits. Need two parts? Make two quotes.
* 1–2 sentences, at most 70 words each. Choose the span that best shows *how* the country
  addressed the issue.
* Each quote names the passage it came from (`p1`, `p2`, …). At review, a quote may come from
  elsewhere in the statement: it then names `"full"` and is checked verbatim against the whole text.

## 4. Commitments — every one, verbatim

Record each sentence in which the country states an action **about information integrity**
(not the statement's other topics). Quote the sentence verbatim (same rules as quotes).

| type | meaning | example shape |
|---|---|---|
| `pledge` | The country commits to a future action of its own | "we will…", "my Government is committed to…", "we intend to…" |
| `action` | The country reports an action it has taken or is taking | "we have adopted a law…", "we launched…", "we are hosting…" |
| `support` | The country endorses or joins a specific international initiative, instrument or process | "we support the Global Digital Compact", "we have joined the…" |
| `call` | The country calls on others to act. **Not a commitment**, recorded so the two can be told apart | "we call on…", "the international community must…", "we urge…" |

`theme` — exactly one: `legislation_regulation`, `institutions_programmes`, `education_literacy`,
`international_cooperation`, `un_frameworks`, `ai_governance`, `media_freedom`,
`capacity_financing`, `platform_accountability`.

Do not upgrade a call into a pledge. "We must fight disinformation" is a `call` (it asks
everyone); "we will fight disinformation" is a `pledge`.

## 5. Summary

One or two sentences, at most 45 words, saying **how** the country addressed it. Neutral and
specific. Only what the quotes support — no motives, no adjectives the text does not use, no
facts from outside the statement. For `adjacent`, say what related thing it said. For `none`,
leave empty and fill `relevance_reason`.

## 6. Attribution

`attributed_to`: who the statement says spreads disinformation, propaganda or hate, **in its own
words** ("the Russian Federation", "terrorist groups", "the militia's sponsors", "certain vested
groups"). Empty list when nobody is named. Never infer.

## 7. Record format

```json
{
  "iso": "DEU",
  "country": "Germany",
  "relevance": "substantive",
  "relevance_reason": "One sentence on why this level.",
  "summary": "…",
  "framings": ["ai_tech", "democracy"],
  "quotes": [{"id": "q1", "passage": "p2", "text": "…verbatim…"}],
  "framing_evidence": {"ai_tech": ["q1"], "democracy": ["q1"]},
  "commitments": [{"id": "c1", "passage": "p2", "text": "…verbatim…", "type": "pledge", "theme": "education_literacy"}],
  "attributed_to": [],
  "notes": ""
}
```

`notes`: anything the analyst should know — a transcript that garbles a key word, a passage
that only makes sense with context, a statement where relevance was a close call.

---

## 8. Consistency rules (added before review, from the coders' close calls)

These settle the places where the four coders reasonably read the codebook differently. The
review applies them to every record.

1. **Foreign interference in elections or democratic processes** by another state is
   `democracy` (what is attacked), plus `conflict_security` when it is framed as hostile state
   action or hybrid warfare. `sovereignty` is reserved for the *non-interference / information
   security / narrative dominance by powerful states* framing — the one in which the speaker
   objects to others shaping its information space as a matter of state sovereignty.
2. **A commitment counts only if the statement itself ties it to information integrity** —
   in the same sentence, or by an explicit link ("this is why…", "to that end…", "that
   applies equally to…"). Being in the same paragraph is not enough. Support for the Global
   Digital Compact, an AI process or a digital strategy is recorded only when the statement
   connects it to disinformation, hate speech, online harms or the information space.
3. **A commitment wider than information integrity** (a national security strategy that also
   covers disinformation) is recorded when information integrity is named within its scope.
4. **A framing cannot rest on the session's theme** ("Restoring Trust…") or on context
   outside the quoted text. If no quote shows it, drop the framing.
5. **`targeted`** needs the statement to say the country (or its people, forces or
   institutions) is the object of disinformation, propaganda or smear campaigns — named
   actor or not.
6. **Relevance**: `central` = at least a dedicated paragraph (even a short one) or repeated
   returns to the subject; `substantive` = at least one full sentence making a specific point.
   A single clause inside a list stays `passing`.
