"""Independent report snapshot. Never change the assessor's approved record."""

import time
from typing import Literal
from pydantic import BaseModel, Field
from core import edit, HTTPException, running
from nonverbal import Observation, summary
from evidence import LIMITS
from collections import defaultdict


class ReportRequest(BaseModel, extra="forbid"):
    mode: Literal["full", "saved"]
    samples: list[Observation] = Field(default_factory=list, max_length=432000)
    degraded: bool = False
    gazeRejected: int | None = Field(None, ge=0, le=432000)


def build_report(d, request):
    duration = d["duration"]
    if duration > 86400000:
        raise HTTPException(422, "duration")
    if request.mode == "full":
        if (
            not d.get("ready")
            or len(request.samples) != (duration + 199) // 200
            or any(s.time != i * 200 for i, s in enumerate(request.samples))
        ):
            raise HTTPException(422, "incomplete_scan")
        store = {
            str(i): s.model_dump(exclude_none=True)
            for i, s in enumerate(request.samples)
        }
    else:
        store = d.get("observations", {})
    if not store:
        raise HTTPException(409, "no_samples")
    total = max(1, (duration + 199) // 200, max(map(int, store)) + 1)
    duration = max(duration, (total - 1) * 200 + 1)
    groups = []
    for i in range(total):
        quality = store.get(str(i), {}).get("quality", "missing")
        if not groups or groups[-1]["quality"] != quality:
            groups.append(dict(quality=quality, startMs=i * 200))
        groups[-1]["endMs"] = min((i + 1) * 200, duration)
    result = summary(dict(d, observations=store))
    if request.mode == "saved":
        result["eyeDips"] = [
            row
            for row in d.get("signals", [])
            if row["kind"] == "eyeDip" and row.get("duration")
        ]
    by_track = defaultdict(list)
    for sample in store.values():
        if sample["quality"] == "usable":
            by_track[sample["track"]].append(sample)
    for track in result["tracks"]:
        if not track["baseline"]:
            continue
        valid = by_track[track["track"]]
        ranges = {}
        for key, limit in LIMITS.items():
            values = [s[key] for s in valid]
            baseline = track["baseline"][key]
            ranges[key] = dict(
                low=min(values),
                high=max(values),
                threshold=limit,
                changed=sum(round(abs(v - baseline), 3) >= limit for v in values),
            )
        track["ranges"] = ranges
    return dict(
        schema="observer.result.v1",
        sessionId=d["id"],
        title=d["title"],
        duration=duration,
        generatedAt=int(time.time() * 1000),
        mode=request.mode,
        flags=d.get("flags", []),
        degraded=request.degraded,
        gazeRejected=request.gazeRejected,
        expected=total,
        intervals=groups,
        nonverbal=result,
    )


def generate(sid, request):
    with edit(sid) as d:
        if sid in running:
            raise HTTPException(409, "processing")
        d["lastResult"] = build_report(d, request)
        return d["lastResult"]
