"""Descriptive observations. No decision or scoring inputs."""

from typing import Literal
from statistics import median
from pydantic import BaseModel, Field, model_validator
from speech_context import link_events
from core import edit
from evidence import evidence


class Observation(BaseModel, extra="forbid"):
    time: int = Field(ge=0, le=86400000)
    track: int = Field(ge=0)
    quality: Literal[
        "usable", "noFace", "multiple", "small", "side", "motion", "dark", "box"
    ]
    tilt: float | None = Field(None, ge=-180, le=180)
    mouth: float | None = Field(None, ge=0, le=200)
    brow: float | None = Field(None, ge=-200, le=200)
    hand: bool | None = None

    @model_validator(mode="after")
    def check(self):
        if self.quality == "usable" and (
            not self.track or None in (self.tilt, self.mouth, self.brow)
        ):
            raise ValueError("incomplete")
        return self


class Signal(BaseModel, extra="forbid"):
    time: int = Field(ge=0, le=86400000)
    track: int = Field(ge=0)
    kind: Literal[
        "tilt", "brow", "mouth", "brief", "shoulder", "pitch", "level", "pause"
    ]
    value: float = Field(ge=-1000, le=5000)
    base: float = Field(ge=-1000, le=5000)
    duration: int | None = Field(None, ge=60, le=500)


class Batch(BaseModel, extra="forbid"):
    consent: Literal[True]
    samples: list[Observation] = Field(max_length=500)


class LocalBatch(Batch):
    signals: list[Signal] = Field(default_factory=list, max_length=300)


def ingest(sid, batch, external=False):
    with edit(sid) as d:
        if not external and isinstance(batch, LocalBatch) and batch.signals:
            saved = {
                (r["kind"], r["time"], r["track"]): r for r in d.get("signals", [])
            }
            for item in batch.signals:
                saved[item.kind, item.time, item.track] = item.model_dump(
                    exclude_none=True
                )
            d["signals"] = sorted(
                saved.values(), key=lambda r: r["time"], reverse=True
            )[:300]
        if external:
            d["externalObservations"] = True
        if not external and (d.get("externalObservations") or d.get("approved")):
            return {"count": len(d.get("observations", {}))}
        store = d.setdefault("observations", {})
        for row in batch.samples:
            key = str(row.time // 200)
            val = row.model_dump(exclude_none=True)
            if store.get(key) != val:
                store[key] = val
                d["approved"] = False
        if not d.get("mediaId"):
            d["duration"] = max(
                d["duration"], max((s.time for s in batch.samples), default=0)
            )
        return {"count": len(store)}


def summary(d):
    rows = sorted(d.get("observations", {}).values(), key=lambda r: r["time"])
    reasons = {}
    groups = {}
    for r in rows:
        if r["quality"] != "usable":
            reasons[r["quality"]] = reasons.get(r["quality"], 0) + 1
        else:
            groups.setdefault(r["track"], []).append(r)
    result = dict(
        schema="nonverbal.v1",
        sampleCount=len(rows),
        usable=sum(map(len, groups.values())),
        excluded=reasons,
        tracks=[],
        sources=[
            "10.1002/job.2670",
            "10.1177/14705958241244689",
            "10.1177/09567976251331041",
        ],
    )
    for k, items in groups.items():
        track = dict(
            track=k,
            count=len(items),
            startMs=items[0]["time"],
            endMs=items[-1]["time"],
            events=[],
            baseline={},
        )
        result["tracks"].append(track)
        if len(items) < 10:
            continue
        for field, unit, min_change in [
            ("tilt", "deg", 7),
            ("mouth", "% IOD", 10),
            ("brow", "% IOD", 5),
        ]:
            base = median(x[field] for x in items)
            track["baseline"][field] = round(base, 1)
            candidates = []
            for i in range(2, len(items)):
                a, b, c = items[i - 2 : i + 1]
                if max(c["time"] - b["time"], b["time"] - a["time"]) > 450:
                    continue
                delta = median(x[field] for x in (a, b, c)) - base
                if abs(delta) >= min_change and all(
                    (x[field] - base) * delta > 0 and abs(x[field] - base) >= min_change
                    for x in (a, b, c)
                ):
                    candidates.append((abs(delta), b["time"], delta))
            if candidates:
                _, at, delta = max(candidates)
                track["events"].append(
                    dict(
                        kind=field,
                        atMs=at,
                        unit=unit,
                        value=round(base + delta, 1),
                        delta=round(delta, 1),
                    )
                )
        hands = [x for x in items if x.get("hand") is True]
        if len(hands) >= 3:
            track["events"].append(
                dict(
                    kind="hand", atMs=hands[0]["time"], unit="samples", value=len(hands)
                )
            )
        for event in track["events"]:
            event["context"] = [
                {
                    key: w.get(key)
                    for key in (
                        "id",
                        "revision",
                        "text",
                        "speakerId",
                        "startMs",
                        "endMs",
                    )
                }
                for w in d["words"]
                if not w.get("withdrawn")
                and w["startMs"] <= event["atMs"] + 500
                and w["endMs"] >= event["atMs"] - 500
            ]
    link_events(result, d["words"])
    result["evidence"] = evidence(d["words"], rows, result["tracks"])
    return result
