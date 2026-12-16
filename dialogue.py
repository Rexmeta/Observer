"""Review prompts derived from the current transcript revision only."""

import re
from core import comparisons
from evidence import RULES

# Opposite wording is a reason to check time and context, not a contradiction by itself.
states = [
    (
        r"(?:저는|제가|나는|지금)\s*(?:좀\s*|조금\s*)?긴장(?:돼|됩|되네요|하고 있)|\bi(?: am|'m| feel) (?:very )?nervous\b",
        r"(?:저는|제가|나는|지금)\s*(?:전혀\s*)?(?:긴장(?:하지 않|되지 않| 안)|안 긴장)|\bi(?: am|'m) not nervous\b",
    ),
    (
        r"(?:저는|제가|나는|지금)\s*(?:좀\s*)?불안(?:해요|합니다)|\bi(?: am|'m| feel) anxious\b",
        r"(?:저는|제가|나는|지금)\s*불안하지 않|\bi(?: am|'m) not anxious\b",
    ),
]


def dialogue(d):
    words = [w for w in d["words"] if not w.get("withdrawn")]
    prompts = []

    def emit(kind, right, left=None):
        prompts.append(
            dict(
                kind=kind,
                time=right["startMs"],
                right=right["id"],
                left=left["id"] if left else None,
            )
        )

    for pair in comparisons(d):
        if not pair["answer"]:
            emit("numbers", pair["right"], pair["left"])
    # Unattributed automatic transcripts may contain different speakers.
    unassigned = [
        dict(w, speakerId="unassigned") for w in words if not w.get("speakerId")
    ]
    for pair in comparisons(dict(words=unassigned, resolved={})):
        emit("unassigned", pair["right"], pair["left"])
    previous = {}
    for w in words:
        text = w["text"]
        if re.search(r"\?|라고|라면|[“”]", text):
            continue
        if RULES["emotion"].search(text):
            emit("emotion", w)
        if RULES["verification"].search(text):
            emit("source", w)
        if not w.get("speakerId"):
            continue
        for i, patterns in enumerate(states):
            matched = [j for j, p in enumerate(patterns) if re.search(p, text, re.I)]
            if len(matched) != 1:
                continue
            key = (w["speakerId"], w.get("context"), i)
            if key in previous:
                old, prior = previous[key]
                if old != matched[0] and prior["endMs"] <= w["startMs"]:
                    emit("wording", w, prior)
            previous[key] = (matched[0], w)
    return sorted(prompts, key=lambda x: x["time"], reverse=True)
