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


def test_mouth_audio():
    def sample(t, track, mouth, voice):
        return Observation(
            time=t,
            quality="usable",
            track=track,
            tilt=0,
            mouth=mouth,
            brow=20,
            voice=voice,
            detail=dict(irisX=-4, irisY=2),
        ).model_dump(exclude_none=True)

    result = report(
        [
            sample(0, 1, 1, False),
            sample(200, 1, 6, True),
            sample(400, 1, 0, None),
            sample(800, 1, 9, True),
            sample(1000, 2, 0, True),
            sample(1200, 2, 8, False),
        ]
    )
    first, second = result["mouthAudio"]
    assert first == dict(
        track=1,
        pairs=1,
        unknown=1,
        movement=1,
        voice=1,
        both=1,
        examples=[dict(time=200, delta=5, voice=True)],
    )
    assert second["pairs"] == second["movement"] == 1
    assert second["both"] == second["voice"] == 0
    assert result["facialMetrics"][0]["full"]["irisY"]["count"] == 4


def test_recording_voice_backfill():
    from core import fill_voice

    rows = [[-18, 110, True, False] for _ in range(10)]
    data = dict(
        observations={
            "0": dict(time=80),
            "1": dict(time=100, voice=False),
            "2": dict(time=180),
        }
    )
    rows[-1][-1] = True
    fill_voice(data, rows, 0)
    a, b, c = data["observations"].values()
    assert a["voice"] and not b["voice"] and "voice" not in c
    data["approved"] = True
    rows[-1][-1] = False
    fill_voice(data, rows, 0)
    assert "voice" not in c
