"""Descriptive observations. No decision or scoring inputs."""

from typing import Literal
from statistics import median
from pydantic import BaseModel, Field, model_validator
from speech_context import link_events
from core import edit
from evidence import evidence


class FaceDetail(BaseModel, extra="forbid"):
    gazeYaw: float | None = Field(None, ge=-85, le=85)
    gazePitch: float | None = Field(None, ge=-70, le=70)
    lipOpen: float | None = Field(None, ge=0, le=150)
    irisX: float | None = Field(None, ge=-50, le=50)
    irisY: float | None = Field(None, ge=-50, le=50)
    yaw: float | None = Field(None, ge=-180, le=180)
    pitch: float | None = Field(None, ge=-180, le=180)
    roll: float | None = Field(None, ge=-180, le=180)
    eyeL: float | None = Field(None, ge=0, le=70)
    eyeR: float | None = Field(None, ge=0, le=70)
    browL: float | None = Field(None, ge=-200, le=200)
    browR: float | None = Field(None, ge=-200, le=200)
    cornerL: float | None = Field(None, ge=-200, le=200)
    cornerR: float | None = Field(None, ge=-200, le=200)
    handOverlap: bool | None = None


class Observation(BaseModel, extra="forbid"):
    time: int = Field(ge=0, le=86400000)
    track: int = Field(ge=0)
    quality: Literal[
        "usable",
        "noFace",
        "multiple",
        "small",
        "side",
        "motion",
        "dark",
        "box",
        "partial",
    ]
    voice: bool | None = None
    detail: FaceDetail | None = None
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
        "irisX",
        "irisY",
        "eyeDip",
        "yaw",
        "headPitch",
        "eyeGap",
        "browGap",
        "lipGap",
        "tilt",
        "brow",
        "mouth",
        "brief",
        "shoulder",
        "pitch",
        "level",
        "pause",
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


def face_metrics(rows):
    # Never pool limited estimates into the normal event baseline.
    groups = {}
    for r in rows:
        d = r.get("detail")
        if (
            not d
            or not r["track"]
            or r["quality"] not in ("usable", "small", "side", "partial")
        ):
            continue
        group = groups.setdefault(
            r["track"], dict(track=r["track"], full={}, limited={}, handOverlap=0)
        )
        group["handOverlap"] += int(bool(d.get("handOverlap")))
        bucket = group["full" if r["quality"] == "usable" else "limited"]
        for key in FaceDetail.model_fields:
            if key != "handOverlap" and d.get(key) is not None:
                bucket.setdefault(key, []).append(d[key])
    for group in groups.values():
        for bucket in (group["full"], group["limited"]):
            for key, values in bucket.items():
                bucket[key] = dict(
                    count=len(values),
                    median=round(median(values), 1),
                    low=min(values),
                    high=max(values),
                )
    return list(groups.values())


def metric(row, key):
    if key in ("tilt", "mouth", "brow"):
        return row[key]
    detail = row.get("detail") or {}
    if key in ("irisX", "irisY"):
        return detail.get(key)
    if key in ("yaw", "headPitch"):
        return detail.get("yaw" if key == "yaw" else "pitch")
    prefix = {"eyeGap": "eye", "browGap": "brow", "lipGap": "corner"}[key]
    left, right = detail.get(prefix + "L"), detail.get(prefix + "R")
    return None if left is None or right is None else round(left - right, 1)


def mouth_audio(rows):
    # One comparison per adjacent pair, never across missing samples or tracks.
    groups = {}
    for a, b in zip(rows, rows[1:]):
        if (
            a["quality"] != "usable"
            or b["quality"] != "usable"
            or a["track"] != b["track"]
            or not 80 <= b["time"] - a["time"] <= 320
        ):
            continue
        group = groups.setdefault(
            b["track"],
            dict(
                track=b["track"],
                pairs=0,
                unknown=0,
                voice=0,
                movement=0,
                both=0,
                examples=[],
            ),
        )
        if b.get("voice") is None:
            group["unknown"] += 1
            continue
        delta = round(b["mouth"] - a["mouth"], 1)
        moved = abs(delta) >= 5
        group["pairs"] += 1
        group["voice"] += int(b["voice"])
        group["movement"] += int(moved)
        group["both"] += int(moved and b["voice"])
        if moved:
            examples = group["examples"]
            if not examples or b["time"] - examples[-1]["time"] >= 1000:
                if len(examples) < 5:
                    examples.append(dict(time=b["time"], delta=delta, voice=b["voice"]))
    return list(groups.values())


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
        facialMetrics=face_metrics(rows),
        mouthAudio=mouth_audio(rows),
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
            ("eyeGap", "EAR ×100", 10),
            ("browGap", "% IOD", 5),
            ("lipGap", "% IOD", 5),
            ("irisX", "% EW", 8),
            ("irisY", "% EW", 6),
            ("yaw", "°", 12),
            ("headPitch", "°", 10),
        ]:
            values = [metric(x, field) for x in items]
            valid = [v for v in values if v is not None]
            if len(valid) < 10:
                continue
            base = median(valid)
            if field in ("tilt", "brow", "mouth"):
                track["baseline"][field] = round(base, 1)
            else:
                track.setdefault("detailBaseline", {})[field] = round(base, 1)
            candidates = []
            for i in range(2, len(items)):
                a, b, c = items[i - 2 : i + 1]
                if max(c["time"] - b["time"], b["time"] - a["time"]) > 450:
                    continue
                window = values[i - 2 : i + 1]
                if None in window:
                    continue
                delta = median(window) - base
                if abs(delta) >= min_change and all(
                    (x - base) * delta > 0 and abs(x - base) >= min_change
                    for x in window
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
