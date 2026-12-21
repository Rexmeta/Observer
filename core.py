import os, sqlite3, json, threading, subprocess, shutil, re, uuid
from pathlib import Path
from contextlib import contextmanager
from fastapi import HTTPException
from signal_analysis import analyze, spans
import numpy as np

root = Path(os.getenv("OBSERVER_DATA", "data")).resolve()
root.mkdir(mode=0o700, parents=True, exist_ok=True)


def fill_voice(data, rows, offset):
    """Complete delayed live observations from recorded audio on the media clock."""
    if data.get("approved") or data.get("externalObservations"):
        return
    for row in data.get("observations", {}).values():
        index = (row["time"] - offset) // 20
        if row.get("voice") is not None or not 4 <= index < len(rows):
            continue
        window = rows[index - 4 : index + 1]
        if not any(r[3] for r in window):
            row["voice"] = sum(bool(r[2]) for r in window) >= 3


def uid():
    return uuid.uuid4().hex


@contextmanager
def db():
    conn = sqlite3.connect(root / "db.sqlite", timeout=15)
    try:
        conn.execute("pragma secure_delete=ON")
        with conn:
            yield conn
    finally:
        conn.close()


with db() as c:
    c.executescript("""
    create table if not exists sessions(id text primary key,owner text,external text,data text,unique(owner,external));
    create table if not exists jobs(id text primary key,sid text,status text,pct int,error text);
    create table if not exists calls(sid text,k text,v text,primary key(sid,k));
    create table if not exists hooks(id text primary key,sid text,name text,attempt int,next int,state text);
    """)


def create(title, owner="local", external=None):
    sid = uid()
    data = dict(
        id=sid,
        title=title,
        words=[],
        marks=[],
        reports=[],
        review={},
        history=[],
        resolved={},
        flags=[],
        duration=0,
    )
    with db() as c:
        c.execute("begin immediate")
        if external:
            row = c.execute(
                "select id from sessions where owner=? and external=?",
                (owner, external),
            ).fetchone()
            if row:
                return row[0]
        (root / sid).mkdir()
        c.execute(
            "insert into sessions values(?,?,?,?)",
            (sid, owner, external, json.dumps(data)),
        )
    return sid


def get(sid, owner=None, conn=None):
    if conn is None:
        with db() as c:
            return get(sid, owner, c)
    row = conn.execute("select owner,data from sessions where id=?", (sid,)).fetchone()
    if not row or owner is not None and row[0] != owner:
        raise HTTPException(404, "session")
    return json.loads(row[1])


def listing(owner=None):
    with db() as c:
        return [
            dict(id=s, title=t, duration=d)
            for s, t, d in c.execute(
                "select id,json_extract(data,'$.title'),json_extract(data,'$.duration') from sessions where (? is null or owner=?) order by rowid desc",
                (owner, owner),
            )
        ]


@contextmanager
def edit(sid):
    with db() as c:
        c.execute("begin immediate")
        data = get(sid, conn=c)
        yield data
        c.execute(
            "update sessions set data=? where id=?",
            (json.dumps(data, ensure_ascii=False), sid),
        )


def word(data, w):
    old = next((x for x in data["words"] if x["id"] == w["id"]), None)
    if old:
        if old["revision"] >= w["revision"]:
            return
        data["words"].remove(old)
        for r in data["review"].get("items", []):
            if w["id"] in (r.get("support"), r.get("contra")):
                for field in ["support", "contra", "score"]:
                    r.pop(field, None)
        data["resolved"] = {}
    data["approved"] = False
    data["words"].append(w)
    data["words"].sort(key=lambda x: x["startMs"])


def comparisons(d):
    seen = {}
    for w in d["words"]:
        if w.get("withdrawn") or not w.get("speakerId"):
            continue
        t = w["text"].strip()
        if re.search(
            r"정정|초기|현재|계획|실적|가정|초안|최종|\?|라고|라면|수정|[“”]|\b(?:correction|actually|draft|forecast|initially|currently|revised)\b",
            t,
            re.I,
        ):
            continue
        pattern = r"\d{4}[-./]\d{1,2}[-./]\d{1,2}|(?:\d{4}년\s*)?\d{1,2}월\s*\d{1,2}일|\d+(?:[.,]\d+)*"
        nums = re.findall(pattern, t)
        if len(nums) != 1 or not re.search(
            r"\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d\s*(명|원|개|년|월|일|%|시간|건|대|주|분|회|(?:people|employees|days?|weeks?|months?|years?|hours?|minutes?|items?|units?|dollars?|percent)\b)",
            t,
            re.I,
        ):
            continue
        key = (w["speakerId"], w.get("context"), re.sub(pattern, "#", t))
        a = seen.get(key)
        if a and a["text"].strip() != t:
            k = json.dumps([a["id"], a["revision"], w["id"], w["revision"]])
            yield dict(id=k, left=a, right=w, answer=d["resolved"].get(k))
        seen[key] = w


def upload(sid, file):
    d = get(sid)
    if d.get("mediaId"):
        raise HTTPException(409, "new session required")
    folder = root / sid
    temp = folder / (uid() + ".tmp")
    try:
        with temp.open("wb") as out:
            while chunk := file.read(1024**2):
                if shutil.disk_usage(root).free < 128 * 1024**2:
                    raise HTTPException(507, "storage")
                out.write(chunk)
        meta = json.loads(
            subprocess.check_output(
                [
                    "ffprobe",
                    "-protocol_whitelist",
                    "file",
                    "-f",
                    container(temp),
                    "-v",
                    "quiet",
                    "-show_streams",
                    "-show_format",
                    "-of",
                    "json",
                    str(temp),
                ],
                timeout=30,
            )
        )
        video = next(x for x in meta["streams"] if x["codec_type"] == "video")
        audio = next((x for x in meta["streams"] if x["codec_type"] == "audio"), None)
        mid = uid()
        with edit(sid) as d:
            if d.get("mediaId"):
                raise HTTPException(409)
            temp.replace(folder / "original")
            d.update(
                mediaId=mid,
                codec=video["codec_name"],
                audio=audio and audio["codec_name"],
                duration=int(float(meta["format"].get("duration", 0)) * 1000),
                size=[video["width"], video["height"]],
                pts=video.get("start_time"),
                fps=video.get("avg_frame_rate"),
            )
        return mid
    except (StopIteration, subprocess.SubprocessError, ValueError):
        raise HTTPException(422, "invalid video")
    finally:
        temp.unlink(missing_ok=True)


def container(p):
    with p.open("rb") as f:
        b = f.read(12)
    if b[:4] == bytes.fromhex("1a45dfa3"):
        return "matroska"
    if b[4:8] in [b"ftyp", b"moov", b"mdat", b"wide", b"free"]:
        return "mov"
    raise HTTPException(422, "container")


def status(j, owner=None):
    with db() as c:
        r = c.execute(
            "select sid,status,pct,error from jobs where id=?", (j,)
        ).fetchone()
        if not r:
            raise HTTPException(404)
        get(r[0], owner, c)
        return dict(sessionId=r[0], status=r[1], progress=r[2], error=r[3])


def progress(j, state, p, error=None):
    with db() as c:
        c.execute(
            "update jobs set status=?,pct=?,error=? where id=?", (state, p, error, j)
        )


running = {}
start_guard = threading.Lock()


def start(sid):
    with start_guard:
        return _start(sid)


def _start(sid):
    with edit(sid) as d:
        if not d.get("mediaId"):
            raise HTTPException(409, "media")
        if sid in running:
            return running[sid][0]
        if d.get("job"):
            with db() as c:
                row = c.execute(
                    "select id from jobs where id=? and status='running'", (d["job"],)
                ).fetchone()
                if row:
                    return row[0]
        j = uid()
        d.update(job=j, approved=False)
    with db() as c:
        c.execute("insert into jobs values(?,?,?,?,?)", (j, sid, "running", 0, None))
    stop = threading.Event()
    thread = threading.Thread(target=process, args=(sid, j, stop), daemon=True)
    running[sid] = (j, stop, thread)
    thread.start()
    return j


model = None
lock = threading.Lock()


def stt(raw, offset, lang="ko"):
    global model
    from faster_whisper import WhisperModel

    with lock:
        if model is None:
            model = WhisperModel(
                "models",
                device="cpu",
                compute_type="int8",
                cpu_threads=3,
                local_files_only=True,
            )
        segments, _ = model.transcribe(
            np.frombuffer(raw, "<i2").astype("float32") / 32768,
            language=lang,
            vad_filter=True,
            beam_size=2,
            condition_on_previous_text=False,
        )
        return [
            dict(
                id=uid(),
                revision=1,
                startMs=offset + round(x.start * 1000),
                endMs=offset + round(x.end * 1000),
                speakerId=None,
                text=x.text.strip(),
                source="whisper",
            )
            for x in segments
            if x.text.strip()
        ]


def notify(sid, name):
    if os.getenv("HOOK_URL") and os.getenv("HOOK_SECRET"):
        with db() as c:
            c.execute(
                "insert into hooks values(?,?,?,0,0,'pending')", (uid(), sid, name)
            )


def process(sid, j, stop):
    f = root / sid
    d = get(sid)

    def check():
        if stop.is_set():
            raise InterruptedError

    try:
        if not (f / "play.mp4").exists():
            args = [
                "ffmpeg",
                "-nostdin",
                "-loglevel",
                "quiet",
                "-y",
                "-protocol_whitelist",
                "file",
                "-f",
                container(f / "original"),
                "-i",
                "original",
                "-map",
                "0:v:0",
                "-map",
                "0:a:0?",
                "-c:v",
                "libx264",
                "-threads",
                "3",
                "-preset",
                "veryfast",
                "-crf",
                "18",
                "-vf",
                "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                "-pix_fmt",
                "yuv420p",
                "-fps_mode",
                "vfr",
                "-c:a",
                "aac",
                "-movflags",
                "+faststart",
                "tmp.mp4",
            ]
            with subprocess.Popen(args, cwd=f) as proc:
                while proc.poll() is None:
                    if stop.wait(0.2):
                        proc.kill()
                        check()
                    if shutil.disk_usage(root).free < 64 * 1024**2:
                        proc.kill()
                        raise OSError
                if proc.returncode:
                    raise ValueError
            (f / "tmp.mp4").rename(f / "play.mp4")
        length = round(
            float(
                subprocess.check_output(
                    [
                        "ffprobe",
                        "-v",
                        "quiet",
                        "-show_entries",
                        "format=duration",
                        "-of",
                        "csv=p=0",
                        str(f / "play.mp4"),
                    ]
                )
            )
            * 1000
        )
        flags = [] if d["audio"] else ["no audio"]
        with edit(sid) as data:
            data.update(duration=length, ready=True)
        progress(j, "running", 25)
        for offset in range(0, length, 30000) if d["audio"] else []:
            check()
            part = f / f"{offset:012}.pcm.json"
            raw = subprocess.check_output(
                [
                    "ffmpeg",
                    "-loglevel",
                    "quiet",
                    "-ss",
                    str(offset / 1000),
                    "-i",
                    str(f / "play.mp4"),
                    "-t",
                    "30",
                    "-ac",
                    "1",
                    "-ar",
                    "16000",
                    "-af",
                    "aresample=async=1:first_pts=0",
                    "-f",
                    "s16le",
                    "-",
                ]
            )
            if not part.exists():
                rows = analyze(raw)
                (f / "tmp.json").write_text(json.dumps(rows))
                (f / "tmp.json").replace(part)
            else:
                rows = json.loads(part.read_text())
            if d.get("observations"):
                with edit(sid) as data:
                    fill_voice(data, rows, offset)
            if any(r[3] for r in rows):
                flags.append("clipping")
            if any(r[2] for r in rows) and not (f / str(offset)).exists():
                try:
                    words = stt(raw, offset, d.get("lang", "ko"))
                    check()
                    with edit(sid) as data:
                        for w in words:
                            if not any(
                                (
                                    x["text"] == w["text"]
                                    and abs(x["endMs"] - w["startMs"]) < 400
                                )
                                or (
                                    x["startMs"] < w["endMs"]
                                    and w["startMs"] < x["endMs"]
                                )
                                for x in data["words"]
                            ):
                                word(data, w)
                    (f / str(offset)).touch()
                except (ValueError, RuntimeError, ImportError, OSError) as e:
                    if isinstance(e, InterruptedError):
                        raise
                    flags.append("STT unavailable")
            progress(j, "running", min(99, 25 + int((offset + 30000) / length * 74)))
        check()
        with edit(sid) as data:
            data["flags"] = sorted(
                set(flags + [x for x in data["flags"] if x != "STT unavailable"])
            )
        progress(j, "done", 100)
        notify(sid, "analysis.completed")
    except InterruptedError:
        progress(j, "cancelled", 0)
    except Exception as e:
        progress(j, "failed", 0, type(e).__name__)
    finally:
        for p in ["tmp.mp4", "tmp.json"]:
            (f / p).unlink(missing_ok=True)
        running.pop(sid, None)


def remove(sid):
    get(sid)
    if sid in running:
        _, stop, t = running[sid]
        stop.set()
        t.join()
    with db() as c:
        for table in ["jobs", "calls", "hooks"]:
            c.execute(f"delete from {table} where sid=?", (sid,))
        c.execute("delete from sessions where id=?", (sid,))
    shutil.rmtree(root / sid, ignore_errors=True)


def samples(sid):
    return [
        r
        for f in sorted((root / sid).glob("*.pcm.json"))
        for r in json.loads(f.read_text())
    ]


def events(sid):
    d = get(sid)

    def event(
        k,
        a,
        b,
        v,
        unit=None,
        source="pcm",
        speaker=None,
        rev=1,
        refs=None,
        key=None,
        quality=None,
    ):
        return dict(
            sessionId=sid,
            eventId=key or f"{sid}:{k}:{a}",
            kind=k,
            startMs=a,
            endMs=b,
            source=source,
            speakerId=speaker,
            value=v,
            unit=unit,
            quality=quality,
            revision=rev,
            evidenceIds=refs or [],
        )

    if d.get("mediaId"):
        yield event(
            "media",
            0,
            d["duration"],
            {k: d.get(k) for k in ("mediaId", "codec", "audio", "pts", "fps", "size")},
            source="ffprobe",
            quality=d["flags"],
        )
    rows = samples(sid)
    rows = rows or d.get("liveAudio", [])
    for k, test in [
        ("quiet", lambda r: r[0] < d.get("threshold", -40)),
        ("nonSpeech", lambda r: not r[2]),
        ("voice", lambda r: r[2]),
    ]:
        for a, b in spans(rows, test, 60 if k == "voice" else 250):
            yield event(k, a, b, b - a, "ms")
    for w in d["words"]:
        if not w.get("withdrawn"):
            yield event(
                "utterance",
                w["startMs"],
                w["endMs"],
                w["text"],
                source=w.get("source", "manual"),
                speaker=w.get("speakerId"),
                rev=w["revision"],
                key=w["id"],
            )
    for m in d["marks"]:
        yield event(
            "bookmark", m["atMs"], None, m["note"], source="manual", key=m["id"]
        )
    for x in comparisons(d):
        yield event(
            "comparison",
            x["left"]["startMs"],
            x["right"]["endMs"],
            x["answer"],
            source="rule",
            refs=[x["left"]["id"], x["right"]["id"]],
        )
    for i, r in enumerate(rows):
        yield event(
            "audio",
            i * 20,
            i * 20 + 20,
            dict(dbfs=r[0], hz=r[1], vad=r[2]),
            quality=["clipping"] if r[3] else [],
        )
    for t, v in d.get("tracking", {}).items():
        yield event("landmarks", int(t), None, v, "normalized", "mediapipe")


def report(d):
    if not d["reports"]:
        raise HTTPException(404, "not approved")
    return d["reports"][-1]
