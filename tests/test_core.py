import time, os, tempfile, json, subprocess
import pytest
import numpy as np

os.environ["OBSERVER_DATA"] = tempfile.mkdtemp()
import core as c
from signal_analysis import analyze, spans
from fastapi.testclient import TestClient
from adapters import rest
from server import app
import tools_mcp as tools


def test_pitch():
    signal = np.sin(2 * np.pi * 150 * np.arange(48000) / 16000) * 13000
    signal[16000:24000] = 0
    rows = analyze(signal.astype("<i2").tobytes())
    assert abs(np.median([r[1] for r in rows if r[1]]) - 150) < 5
    assert list(spans(rows, lambda x: x[0] < -40)) == [(1000, 1500)]
    assert all(r[1] is None for r in analyze(bytes(16000)))


def test_quotes():
    d = {"words": [], "review": {}, "resolved": {}}

    def setword(i, text, v=1):
        c.word(
            d,
            dict(
                id=str(i),
                revision=v,
                startMs=i * 100,
                endMs=i * 100 + 100,
                text=text,
                speakerId="a",
            ),
        )

    setword(1, "전체 5명")
    setword(2, "전체 8명")
    assert len(list(c.comparisons(d))) == 1
    setword(2, "전체 5명", 2)
    assert not list(c.comparisons(d))
    setword(1, "초기 5명", 2)
    setword(2, "현재 8명", 3)
    assert not list(c.comparisons(d))


def test_approval():
    client = TestClient(app)
    assert client.get("/ui/list").status_code == 403
    client.get("/")
    s = c.create("한국어")
    url = "/ui/" + s
    w = dict(id="x", revision=1, startMs=0, endMs=100, text="전체 5명")
    assert client.post(url + "/words", json={"words": [w]}).is_success
    payload = dict(
        review=dict(
            approver="평가자",
            items=[
                dict(name="경청", criteria="", opportunity=True, score=3, support="x")
            ],
        ),
        threshold=-40,
        versions={"x": 1},
    )
    assert client.post(url + "/approve", json=payload).is_success
    original = c.report(c.get(s))
    client.post(url + "/track", json={"0": {"faces": []}})
    assert c.report(c.get(s)) == original
    client.post(url + "/words", json={"words": [dict(w, revision=2, text="전체 8명")]})
    assert not c.get(s)["approved"] and c.report(c.get(s)) == original
    assert "support" not in c.get(s)["review"]["items"][0]
    assert client.post(url + "/approve", json=payload).status_code == 409
    c.remove(s)
    assert not (c.root / s).exists()


def test_api(monkeypatch):
    monkeypatch.setenv("REST_KEYS", json.dumps(dict(a="abc", b="def")))
    client = TestClient(rest)
    assert client.post("/v1/sessions", json=dict(title="x")).status_code == 401
    client.headers["authorization"] = "Bearer abc"
    req = dict(title="x", sourceSystem="example", externalRunId="x")
    s = client.post("/v1/sessions", json=req).json()["sessionId"]
    assert client.post("/v1/sessions", json=req).json()["sessionId"] == s
    url = "/v1/sessions/" + s
    assert (
        client.post(
            url + "/media", files={"file": ("x", b"bad")}, data={"authorized": "true"}
        ).status_code
        == 422
    )
    assert client.get(url + "/report").status_code == 404
    assert client.post(
        url + "/utterances", json=dict(text="data", startMs=0, endMs=100)
    ).is_success
    assert len(client.get(url + "/events").json()["items"]) == 1
    client.headers["authorization"] = "Bearer def"
    assert client.get(url + "/events").status_code == 404
    with pytest.raises(Exception):
        tools.get_transcript(s)


def test_mcp(monkeypatch):
    s = c.create("mcp")
    monkeypatch.setenv("MCP_WRITE", "")
    with pytest.raises(PermissionError):
        tools.add_bookmark(s, 1, "test", "r")
    monkeypatch.setenv("MCP_WRITE", "bookmark")
    assert tools.add_bookmark(s, 1, "test", "r") == tools.add_bookmark(
        s, 1, "test", "r"
    )
    assert len(c.get(s)["marks"]) == 1
    with pytest.raises(ValueError):
        tools.start_analysis("/tmp/file", "default", "r")
    monkeypatch.setenv("MCP_TOKEN", "test")
    with TestClient(tools.http_app(), base_url="http://127.0.0.1:9102") as client:
        assert client.post("/mcp").status_code == 401
        r = client.post(
            "/mcp",
            headers={
                "authorization": "Bearer test",
                "accept": "application/json, text/event-stream",
            },
            json={"jsonrpc": "2.0", "method": "tools/list", "id": 1},
        )
        assert len(r.json()["result"]["tools"]) == 7


def test_file(monkeypatch):
    p = c.root / "blank.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=s=180x320:d=2",
            "-threads",
            "1",
            str(p),
        ],
        check=True,
    )
    s = c.create("no audio")
    c.upload(s, p.open("rb"))
    j = c.start(s)
    if s in c.running:
        c.running[s][1].set()

    def wait():
        for _ in range(300):
            if s not in c.running:
                return
            time.sleep(0.02)

    wait()
    assert c.status(j)["status"] == "cancelled"
    j = c.start(s)
    wait()
    assert c.status(j)["status"] == "done" and "no audio" in c.get(s)["flags"]
    c.remove(s)
    assert not (c.root / s).exists()
    s = c.create("disk")
    from types import SimpleNamespace

    monkeypatch.setattr(c.shutil, "disk_usage", lambda _: SimpleNamespace(free=0))
    with pytest.raises(c.HTTPException) as e:
        c.upload(s, p.open("rb"))
    assert e.value.status_code == 507 and not list((c.root / s).iterdir())


def test_dates():
    d = {
        "words": [
            dict(id=str(i), revision=1, speakerId="b", text=t)
            for i, t in enumerate(["회의는 2026-05-01", "회의는 2026-06-01"])
        ],
        "resolved": {},
    }
    assert len(list(c.comparisons(d))) == 1


def test_camera_supplement(monkeypatch):
    monkeypatch.setenv("REST_KEYS", json.dumps(dict(host="abc", other="def")))
    client = TestClient(rest, headers={"Authorization": "Bearer abc"})
    key = dict(title="camera", sourceSystem="example", externalRunId="camera001")
    s = client.post("/v1/sessions", json=key).json()["sessionId"]
    url = "/v1/sessions/" + s + "/observations"
    rows = [
        dict(
            time=i * 200,
            track=1,
            quality="usable",
            tilt=12 if 4 <= i <= 6 else 0,
            brow=25,
            mouth=10,
            hand=False,
        )
        for i in range(15)
    ]
    rows.append(dict(time=3000, track=1, quality="small"))
    assert client.post(url, json=dict(consent=False, samples=rows)).status_code == 422
    for _ in range(2):
        assert (
            client.post(url, json=dict(consent=True, samples=rows)).json()["count"]
            == 16
        )
    with c.edit(s) as d:
        c.word(
            d,
            dict(
                id="w1",
                speakerId="participant",
                revision=1,
                text="확인",
                startMs=900,
                endMs=1200,
            ),
        )
    preview = client.get(url).json()["nonverbal"]
    assert preview["excluded"] == {"small": 1}
    event = preview["tracks"][0]["events"][0]
    assert (
        event["atMs"] == 1000
        and event["delta"] == 12
        and event["context"][0]["id"] == "w1"
    )
    assert not list((c.root / s).iterdir())
    local = TestClient(app)
    local.get("/")
    local.post(
        "/ui/" + s + "/approve",
        json=dict(
            review=dict(approver="reviewer", items=[]),
            threshold=-40,
            versions={"w1": 1},
        ),
    ).raise_for_status()
    assert c.report(c.get(s))["nonverbal"] == preview
    assert client.get(url, headers={"Authorization": "Bearer def"}).status_code == 404
    assert (
        client.post(
            url, json=dict(consent=True, samples=[dict(rows[0], video="raw")])
        ).status_code
        == 422
    )


def test_speech_associations_and_abstention():
    from nonverbal import summary

    words = [
        dict(
            id=str(i),
            revision=1,
            speakerId="guest",
            startMs=i * 1200,
            endMs=i * 1200 + 1100,
            text="저는 조금 긴장됩니다." if i < 5 else "제가 하겠습니다.",
        )
        for i in range(10)
    ]
    rows = [
        dict(
            time=i * 1200 + j * 200,
            track=1,
            quality="usable",
            tilt=9 if i < 4 else 0,
            brow=20,
            mouth=6,
        )
        for i in range(10)
        for j in range(5)
    ]

    def analyze():
        return summary(dict(words=words, observations=dict(enumerate(rows))))[
            "evidence"
        ]

    e = analyze()
    assert len(e["mentions"]) == 5
    assert e["comparisons"] == [
        dict(
            track=1,
            speakerId="guest",
            tag="emotion",
            metric="tilt",
            withCue=[4, 5],
            withoutCue=[0, 5],
            phi=0.816,
            leaveOneOut=[0.791, 1.0],
        )
    ]
    for key, value in [
        ("speakerId", None),
        ("speakerId", "host"),
        ("withdrawn", True),
        ("endMs", 1300),
    ]:
        old = words[0].copy()
        words[0][key] = value
        assert not analyze()["comparisons"]
        words[0] = old
    for key, value in [("quality", "side"), ("track", 2)]:
        old = rows[1].copy()
        rows[1][key] = value
        assert not analyze()["comparisons"]
        rows[1] = old
    for row in rows:
        row["tilt"] = 0
    assert not analyze()["comparisons"]


def test_mention_provenance():
    from evidence import evidence

    words = [
        dict(id=str(i), revision=2, startMs=i * 2000, endMs=i * 2000 + 1200, text=text)
        for i, text in enumerate(
            [
                "회의록을 확인하겠습니다.",
                "제가 잠깐 놓쳤어요.",
                "Could you repeat that?",
                "저는 긴장됩니다.",
            ]
        )
    ]
    words[-1]["withdrawn"] = True
    result = evidence(words, [], [])
    assert [x["tags"] for x in result["mentions"]] == [
        ["verification"],
        ["attention"],
        ["clarify"],
    ]
    assert result["mentions"][0]["revision"] == 2
    assert not result["comparisons"]


def test_public_links(monkeypatch, tmp_path):
    import links
    from fastapi import HTTPException

    key = "aqz-KE-bpKQ"
    for url in [
        "https://youtu.be/" + key + "?t=1",
        "https://www.youtube.com/watch?v=" + key + "&list=ignored",
        "https://m.youtube.com/shorts/" + key,
        "https://www.youtube-nocookie.com/embed/" + key,
    ]:
        assert links.youtube(url) == key
    assert links.youtube("https://example.org/video.mp4?token=abc") is None
    for url in [
        "file:///etc/hosts",
        "https://youtube.com/playlist?list=1",
        "https://user:pass@example.com/x",
        "https://example.org:1234/x",
        "http://127.0.0.1/x",
        "http://[::1]/x",
        "https://169.254.169.254/",
    ]:
        with pytest.raises(HTTPException):
            links.import_video(links.Link(url=url, authorized=True))
    with pytest.raises(HTTPException) as exc:
        links.copy_video(
            {"content-type": "text/html"}, [], tmp_path / "tmp", time.monotonic() + 60
        )
    assert exc.value.detail == "direct_video"
    monkeypatch.setattr(links, "LIMIT", 3)
    with pytest.raises(HTTPException) as exc:
        links.copy_video({}, [b"123", b"4"], tmp_path / "tmp", time.monotonic() + 60)
    assert exc.value.status_code == 413
    monkeypatch.setenv("https_proxy", "http://example.org")
    monkeypatch.setattr(links, "proxy_bypass", lambda host: False)
    monkeypatch.setattr(
        links.socket,
        "getaddrinfo",
        lambda host, *a, **k: [
            (0, 0, 0, "", ("127.0.0.1" if host == "internal" else "8.8.8.8", 443))
        ],
    )
    from contextlib import nullcontext

    monkeypatch.setattr(
        links.httpx,
        "stream",
        lambda *a, **k: nullcontext(
            links.httpx.Response(302, headers={"Location": "https://internal/v.mp4"})
        ),
    )
    with pytest.raises(HTTPException) as exc:
        links.direct("https://example.com/video", tmp_path / "tmp")
    assert exc.value.detail == "private_address"


def test_youtube_import_and_result(monkeypatch, tmp_path):
    import links
    from pathlib import Path

    client = TestClient(app)
    req = {"url": "https://youtu.be/aqz-KE-bpKQ?token=private", "authorized": True}
    assert client.post("/ui/import", json=req).status_code == 403
    client.get("/")
    assert (
        client.post("/ui/import", json=dict(req, authorized=False)).status_code == 422
    )
    fixture = tmp_path / "source.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=size=160x120:rate=10:duration=3",
            "-c:v",
            "libx264",
            str(fixture),
        ],
        check=True,
    )
    # Simulate only the remote download, keep the local video pipeline real.
    original = subprocess.Popen

    class Downloader:
        def __init__(self, args, cwd, **kwargs):
            assert args[-1] == "https://www.youtube.com/watch?v=aqz-KE-bpKQ"
            assert "--no-playlist" in args
            (Path(cwd) / "video.mp4").write_bytes(fixture.read_bytes())
            self.returncode = 0

        def poll(self):
            return 0

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

    monkeypatch.setattr(
        subprocess,
        "Popen",
        lambda args, *a, **k: (
            Downloader(args, *a, **k) if "yt_dlp" in args else original(args, *a, **k)
        ),
    )
    resp = client.post("/ui/import", json=req)
    assert resp.is_success, resp.text
    sid = resp.json()
    try:
        for _ in range(100):
            if sid not in c.running:
                break
            time.sleep(0.1)
        d = c.get(sid)
        assert d["ready"] and "private" not in json.dumps(d)
        url = "/ui/" + sid + "/result"
        assert client.post(url, json={"mode": "saved"}).status_code == 409
        samples = [
            dict(
                time=i * 200,
                track=1,
                quality="usable",
                tilt=9 if i < 4 else 0,
                mouth=10,
                brow=20,
            )
            for i in range(15)
        ]
        assert (
            client.post(url, json={"mode": "full", "samples": samples[:-1]}).status_code
            == 422
        )
        result = client.post(url, json={"mode": "full", "samples": samples}).json()
        assert result["nonverbal"]["tracks"][0]["ranges"]["tilt"]["changed"] == 4
        assert result["expected"] == 15 and c.get(sid)["lastResult"] == result
        assert not c.get(sid)["reports"]
        assert client.post(
            "/ui/" + sid + "/observations",
            json={"consent": True, "samples": samples[:3]},
        ).is_success
        partial = client.post(url, json={"mode": "saved"}).json()
        assert partial["intervals"][-1] == dict(
            startMs=600, endMs=3000, quality="missing"
        )
        assert partial["nonverbal"]["sampleCount"] == 3
    finally:
        c.remove(sid)


def test_monitor_recomputes_transcript_and_retains_samples():
    client = TestClient(app)
    client.get("/")
    sid = c.create("Dashboard")
    path = "/ui/" + sid

    def say(i, text, speaker="A", revision=1, withdrawn=False):
        item = dict(
            id=str(i),
            startMs=i * 1500,
            endMs=i * 1500 + 1200,
            text=text,
            speakerId=speaker,
            revision=revision,
            withdrawn=withdrawn,
        )
        return client.post(path + "/words", json=dict(words=[item])).json()["dialogue"]

    say(0, "저는 긴장됩니다.")
    assert not any(
        x["kind"] == "wording" for x in say(1, "저는 긴장하지 않습니다.", "B")
    )
    assert any(
        x["kind"] == "wording" and x["left"] == "0"
        for x in say(2, "저는 긴장하지 않습니다.")
    )
    assert not any(
        x["kind"] == "wording"
        for x in say(2, "저는 긴장하지 않습니다.", revision=2, withdrawn=True)
    )
    say(3, "전체 5명", None)
    changes = say(4, "전체 8명", None)
    assert any(x["kind"] == "unassigned" for x in changes)
    assert not any(x["kind"] == "numbers" for x in changes)
    say(5, "We had 7 employees.")
    assert any(x["kind"] == "numbers" for x in say(6, "We had 8 employees."))
    assert not any(
        x["kind"] == "numbers" for x in say(6, "We had 7 employees.", revision=2)
    )
    payload = dict(
        consent=True,
        samples=[],
        signals=[
            dict(time=1200, track=1, kind="brief", base=15, value=24, duration=120)
        ],
    )
    for _ in range(2):
        assert client.post(path + "/observations", json=payload).is_success
    assert client.get(path).json()["signals"] == payload["signals"]
    payload["signals"][0]["kind"] = "lie"
    assert client.post(path + "/observations", json=payload).status_code == 422
    c.remove(sid)


def test_missing_local_speech_runtime(monkeypatch):
    import server

    monkeypatch.setattr(server, "find_spec", lambda name: None)
    assert server.sessions()["stt"] is False
    with pytest.raises(server.HTTPException) as exc:
        server.speech(0, "ko", b"\x00\x00")
    assert exc.value.status_code == 503
