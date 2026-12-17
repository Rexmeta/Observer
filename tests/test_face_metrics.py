from nonverbal import Observation, Signal
from result_report import build_report, ReportRequest


def report(rows):
    signals = [
        Signal(
            time=1000, kind="eyeDip", track=1, base=34, value=10, duration=120
        ).model_dump()
    ]
    d = dict(
        id="test",
        title="test",
        duration=200 * len(rows),
        observations={str(i): x for i, x in enumerate(rows)},
        words=[],
        signals=signals,
    )
    return build_report(d, ReportRequest(mode="saved"))["nonverbal"]


def test_asymmetric_change():
    rows = []
    for i in range(16):
        shift = 6 if 5 <= i <= 7 else 0
        detail = dict(
            yaw=shift * 3,
            browL=30 + shift,
            browR=30 - shift,
            eyeL=28,
            eyeR=29,
            cornerL=shift,
            cornerR=0,
        )
        rows.append(
            Observation(
                time=i * 200,
                quality="usable",
                track=1,
                brow=30,
                mouth=4,
                tilt=0,
                detail=detail,
            ).model_dump(exclude_none=True)
        )
    data = report(rows)
    assert {x["kind"]: x["delta"] for x in data["tracks"][0]["events"]} == {
        "yaw": 18,
        "browGap": 12,
        "lipGap": 6,
    }
    assert data["eyeDips"][0]["duration"] == 120
    del rows[6]["detail"]["browL"]
    assert "browGap" not in {x["kind"] for x in report(rows)["tracks"][0]["events"]}


def test_separate_limited_samples():
    rows = [
        dict(time=0, track=1, quality="small", detail=dict(yaw=30)),
        dict(
            time=200, track=1, quality="partial", detail=dict(eyeL=21, handOverlap=True)
        ),
        dict(time=400, track=2, quality="side", detail=dict(yaw=55)),
    ]
    data = report(rows)
    assert data["usable"] == 0 and not data["tracks"]
    a, b = data["facialMetrics"]
    assert not a["full"] and a["limited"]["yaw"]["median"] == 30
    assert a["handOverlap"] == 1 and "eyeR" not in a["limited"]
    assert b["limited"]["yaw"]["median"] == 55
