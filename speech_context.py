"""Time-aligned discourse cues. Speaker IDs are transcript labels, never face IDs."""

import re
from collections import Counter, defaultdict

STUDIES = {
    "repair": "10.1098/rsos.241632",
    "question": "10.1038/s41598-023-48586-4",
    "focus": "10.5565/rev/isogloss.404",
    "gesture": "10.1177/17470218261450193",
}
RULES = [
    (
        "reported",
        r'[“”"「」]|(?:라고|다고|냐고)\s*(?:말|했|하|들|물)|\b(?:said|told me|according to)\b',
    ),
    ("conditional", r"만약|가정하면|라면|\b(?:if|suppose|assuming)\b"),
    (
        "clarify",
        r"무슨\s*(?:뜻|말)|다시\s*(?:말씀|말해|설명|확인)|맞(?:나요|습니까|을까요)|\b(?:do you mean|could you repeat|clarify|is that right)\b",
    ),
    (
        "correct",
        r"정정|다시\s*말하면|정확히는|아니라|\b(?:i mean|let me correct|to be precise)\b",
    ),
    (
        "question",
        r"[?？]|(?:나요|습니까|인가요|을까요|세요\s*\?)\s*[.!]*$|^(?:who|what|why|where|when|how)\b",
    ),
    ("contrast", r"하지만|반면|그러나|대신|반대로|\b(?:but|whereas|however|instead)\b"),
    (
        "focus",
        r"특히|중요한|핵심|강조|\b(?:especially|in particular|most important|key point)\b",
    ),
    (
        "example",
        r"예를\s*들|예컨대|첫째|둘째|구체적으로|\b(?:for example|for instance|firstly|secondly)\b",
    ),
    ("reason", r"왜냐|때문|따라서|그래서|\b(?:because|therefore|as a result)\b"),
    ("negated", r"않|아닙|아니에요|못했|\b(?:not|never|no)\b|n['’]t\b"),
]
RULES = [(name, re.compile(pattern, re.I)) for name, pattern in RULES]


def timeline(words):
    boundaries = defaultdict(list)
    last = None
    latest_end = 0
    for w in sorted(words, key=lambda x: x["startMs"]):
        text = w.get("text", "").strip()
        if w.get("withdrawn") or not text or w["endMs"] <= w["startMs"]:
            continue
        cues = {name: m[0] for name, pattern in RULES if (m := pattern.search(text))}
        row = dict(
            id=w["id"],
            revision=w.get("revision"),
            speaker=w.get("speakerId"),
            cues=cues,
        )
        if w["startMs"] < latest_end:
            row["ambiguous"] = True
        latest_end = max(latest_end, w["endMs"])
        if last:
            prev, p = last
            gap = w["startMs"] - prev["endMs"]
            if (
                0 <= gap <= 2000
                and p["speaker"]
                and row["speaker"]
                and p["speaker"] != row["speaker"]
                and set(p["cues"]) & {"question", "clarify"}
                and not set(p["cues"]) & {"reported", "conditional"}
                and not set(cues) & {"question", "clarify", "reported", "conditional"}
                and not p.get("ambiguous")
                and not row.get("ambiguous")
            ):
                row["afterQuestion"] = dict(
                    id=prev["id"], revision=p["revision"], text=prev["text"], gapMs=gap
                )
        boundaries[w["startMs"]].append((True, row))
        boundaries[w["endMs"]].append((False, row))
        last = w, row
    active = {}
    spans = []
    start = 0
    for end, changes in sorted(boundaries.items()):
        if active:
            info = (
                next(iter(active.values())) if len(active) == 1 else dict(overlap=True)
            )
            spans.append(dict(startMs=start, endMs=end, **info))
        for add, row in changes:
            if add:
                active[row["id"]] = row
            else:
                active.pop(row["id"], None)
        if len(active) > 1:
            for item in active.values():
                item.pop("afterQuestion", None)
        start = end
    return spans


def link_events(result, words):
    spans = timeline(words)
    counts = Counter()
    for track in result["tracks"]:
        for event in track["events"]:
            at = event["atMs"]
            span = next((s for s in spans if s["startMs"] <= at < s["endMs"]), None)
            status = (
                "missing"
                if not span
                else "overlap"
                if span.get("overlap")
                else "aligned"
            )
            counts[status] += 1
            event["speech"] = dict(status=status, **(span or {}))
            if status != "aligned":
                event["context"] = event["context"][:3]
                continue
            event["context"].sort(key=lambda w: w["id"] != span["id"])
            event["context"] = event["context"][:3]
            cues = span["cues"]
            ref = (
                "gesture"
                if event["kind"] == "hand"
                else "repair"
                if "clarify" in cues and event["kind"] == "brow"
                else "question"
                if "question" in cues and event["kind"] == "brow"
                else "focus"
                if set(cues) & {"focus", "contrast", "correct"}
                else None
            )
            if ref and not set(cues) & {"reported", "conditional"}:
                event["speech"]["doi"] = STUDIES[ref]
    result["speechContext"] = dict(
        schema="observer.speech.v1", counts=dict(counts), studies=STUDIES
    )
