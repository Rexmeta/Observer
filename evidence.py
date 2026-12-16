"""Time-aligned transcript cues and descriptive, within-session associations."""

import re
from bisect import bisect_left
from collections import defaultdict
from math import sqrt
from statistics import median

SOURCES = {
    "emotion": ["10.24839/2325-7342.jn29.4.240", "10.1177/1529100619832930"],
    "verification": [
        "10.1002/acp.3775",
        "10.1177/00938548251387225",
        "10.1111/lcrp.70001",
    ],
    "attention": ["10.3758/s13421-025-01797-8"],
}
# Match reviewable wording, never map it to a psychological label.
PATTERNS = {
    "emotion": r"(?:저는|제가|나는|내가|지금|저도)\s*(?:(?:조금|좀|많이|정말|너무|약간)\s*){0,2}(?:긴장(?:돼|됩|했|되)|불안(?:해|합|했)|당황(?:했|스|해)|기쁘|기뻐|걱정(?:돼|됩|했)|답답(?:해|합)|화가\s*나|안심(?:돼|됩))|\bi(?: am|'m| feel| felt) (?:very |a bit )?(?:nervous|anxious|happy|worried|angry|relieved|confused)\b",
    "verification": r"회의록|계약서|보고서|영수증|기록부|이메일|전자우편|메일함|거래내역|녹취록|로그\s*기록|\b(?:receipts?|emails?|contracts?|reports?|meeting minutes|audit logs?)\b",
    "attention": r"(?:저는|제가|지금|나는|저도)\s*(?:잠시|잠깐|좀)?\s*(?:집중(?:이|을|하고|했|해)|놓쳤|못\s*들었)|\bi (?:missed that|lost focus|was distracted|am concentrating)\b",
    "clarify": r"다시\s*(?:한\s*번\s*)?(?:말씀|설명|말해)|제가\s*이해한|라는\s*말씀|맞게\s*이해|\b(?:could you repeat|if i understand|do you mean)\b",
}
RULES = {k: re.compile(v, re.I) for k, v in PATTERNS.items()}
LIMITS = {"tilt": 7, "brow": 5, "mouth": 10}


def phi(a, b, c, d):
    den = sqrt((a + b) * (c + d) * (a + c) * (b + d))
    return (a * d - b * c) / den if den else None


def sensitivity(*cells):
    # Each possible deletion within a cell gives the same phi.
    values = []
    for i, n in enumerate(cells):
        if n:
            trial = list(cells)
            trial[i] -= 1
            value = phi(*trial)
            if value is None:
                return None
            values.append(value)
    return [round(min(values), 3), round(max(values), 3)]


def evidence(words, rows, tracks):
    active = sorted(
        (w for w in words if not w.get("withdrawn")), key=lambda w: w["startMs"]
    )
    result = {"version": 1, "sources": SOURCES, "mentions": [], "comparisons": []}
    times = [r["time"] for r in rows]
    bases = {t["track"]: t["baseline"] for t in tracks if t["baseline"]}
    groups = defaultdict(list)
    last_end = -1
    for i, w in enumerate(active):
        start, end = w["startMs"], w["endMs"]
        overlap = (
            start < last_end or i + 1 < len(active) and active[i + 1]["startMs"] < end
        )
        last_end = max(last_end, end)
        tags = [kind for kind, rule in RULES.items() if rule.search(w["text"])]
        item = {
            k: w.get(k)
            for k in ("id", "revision", "speakerId", "startMs", "endMs", "text")
        }
        item.update(tags=tags, overlap=overlap)
        if tags:
            result["mentions"].append(item)
        # One equal-length window per utterance, including untagged controls.
        if overlap or end - start < 1000:
            continue
        window = rows[bisect_left(times, start) : bisect_left(times, start + 1000)]
        if len(window) < 4 or any(r["quality"] != "usable" for r in window):
            continue
        track = window[0]["track"]
        if track not in bases or any(r["track"] != track for r in window):
            continue
        if any(b["time"] - a["time"] > 400 for a, b in zip(window, window[1:])):
            continue
        changes = [
            k
            for k, limit in LIMITS.items()
            if abs(median(r[k] for r in window) - bases[track][k]) >= limit
        ]
        item.update(track=track, changes=changes)
        if w.get("speakerId"):
            groups[track, w["speakerId"]].append(item)
    for (track, speaker), items in groups.items():
        for tag in RULES:
            yes = [w for w in items if tag in w["tags"]]
            no = [w for w in items if not w["tags"]]
            if min(len(yes), len(no)) < 5:
                continue
            for metric in LIMITS:
                a = sum(metric in w["changes"] for w in yes)
                b = len(yes) - a
                c = sum(metric in w["changes"] for w in no)
                d = len(no) - c
                coefficient = phi(a, b, c, d)
                if coefficient is None:
                    continue
                result["comparisons"].append(
                    dict(
                        track=track,
                        speakerId=speaker,
                        tag=tag,
                        metric=metric,
                        withCue=[a, len(yes)],
                        withoutCue=[c, len(no)],
                        phi=round(coefficient, 3),
                        leaveOneOut=sensitivity(a, b, c, d),
                    )
                )
    return result
