from importlib.util import find_spec
from result_report import ReportRequest, generate
from links import Link, import_video
from nonverbal import summary, LocalBatch, ingest
from wordmodel import Word
from dialogue import dialogue
from core import (
    Path,
    db,
    listing,
    create,
    edit,
    analyze,
    stt,
    status,
    get,
    comparisons,
    remove,
    upload,
    start,
    root,
    samples,
    events,
    running,
    word,
    uid,
    notify,
    HTTPException,
)
import os, subprocess, time
from fastapi import Body
from fastapi import FastAPI, Request, UploadFile, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
import secrets, mimetypes

mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("application/wasm", ".wasm")

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
secret = secrets.token_urlsafe()


@app.middleware("http")
async def local(req: Request, call):
    if (
        req.url.hostname not in ["localhost", "127.0.0.1", "testserver"]
        or req.headers.get("sec-fetch-site") == "cross-site"
    ):
        return Response(status_code=403)
    if req.url.path.startswith("/ui/"):
        if req.cookies.get("observer") != secret or req.headers.get(
            "origin", str(req.base_url).rstrip("/")
        ) != str(req.base_url).rstrip("/"):
            return Response(status_code=403)
    res = await call(req)
    res.headers["X-Frame-Options"] = "DENY"
    res.headers["Cache-Control"] = "no-store"
    res.headers["Content-Security-Policy"] = (
        "default-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; object-src 'none'; frame-ancestors 'none'"
    )
    if req.url.path == "/":
        res.set_cookie("observer", secret, httponly=True, samesite="strict")
    return res


@app.get("/ui/package")
def package():
    archive = Path("Observer.zip")
    if not archive.is_file():
        raise HTTPException(404)
    return FileResponse(archive, filename="Observer.zip")


def speech_available():
    return find_spec("faster_whisper") is not None and all(
        (Path("models") / name).is_file()
        for name in ("model.bin", "config.json", "tokenizer.json", "vocabulary.txt")
    )


@app.get("/ui/list")
def sessions():
    return dict(
        list=listing(),
        package=Path("Observer.zip").is_file(),
        stt=speech_available(),
        name=os.getenv("PRODUCT", "Observer"),
    )


@app.post("/ui/import")
def import_link(b: Link):
    return import_video(b)


@app.post("/ui/new")
def new(b: dict):
    sid = create(b["title"])
    with edit(sid) as d:
        d["lang"] = "en" if b.get("lang") == "en" else "ko"
    return sid


@app.post("/ui/audio")
def audio(raw: bytes = Body(media_type="application/octet-stream")):
    return analyze(raw)


@app.post("/ui/stt")
def speech(
    offset: int, lang: str, raw: bytes = Body(media_type="application/octet-stream")
):
    if not speech_available():
        raise HTTPException(503, "Local speech recognition is unavailable")
    return stt(raw, offset, lang)


@app.get("/ui/job/{j}")
def job(j: str):
    return status(j)


@app.post("/ui/{sid}/result")
def result(sid: str, b: ReportRequest):
    return generate(sid, b)


@app.post("/ui/{sid}/observations")
def observations(sid: str, b: LocalBatch):
    return ingest(sid, b)


@app.get("/ui/{sid}/observations")
def observation_report(sid: str):
    return summary(get(sid))


@app.get("/ui/{sid}")
def read(sid: str):
    d = get(sid)
    return dict(**d, pairs=list(comparisons(d)), dialogue=dialogue(d))


@app.delete("/ui/{sid}")
def delete(sid: str):
    remove(sid)


@app.post("/ui/{sid}/file")
def file(sid: str, file: UploadFile):
    upload(sid, file.file)
    return start(sid)


@app.get("/ui/{sid}/play")
def play(sid: str):
    get(sid)
    return FileResponse(root / sid / "play.mp4")


@app.get("/ui/{sid}/clip")
def clip(sid: str, at: int):
    d = get(sid)
    if not d.get("ready") or not 0 <= at <= d["duration"]:
        raise HTTPException(409)
    start = max(0, at - 5000)
    try:
        data = subprocess.check_output(
            [
                "ffmpeg",
                "-v",
                "quiet",
                "-ss",
                str(start / 1000),
                "-i",
                str(root / sid / "play.mp4"),
                "-t",
                "10",
                "-threads",
                "2",
                "-vf",
                "scale=min(1280\\,iw):-2",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-c:a",
                "aac",
                "-movflags",
                "frag_keyframe+empty_moov",
                "-f",
                "mp4",
                "-",
            ],
            timeout=90,
        )
        return Response(
            data,
            media_type="video/mp4",
            headers={"Content-Disposition": f'attachment; filename="clip-{at}.mp4"'},
        )
    except subprocess.SubprocessError:
        raise HTTPException(422, "clip")


@app.get("/ui/{sid}/samples")
def sound(sid: str):
    get(sid)
    return samples(sid)


@app.get("/ui/{sid}/events")
def timeline(sid: str):
    return list(events(sid))


@app.post("/ui/{sid}/{action}")
def update(sid: str, action: str, b: dict):
    if action == "start":
        return start(sid)
    if action == "stop":
        if sid in running:
            running[sid][1].set()
        return
    with edit(sid) as d:
        if action == "words":
            try:
                for w in b["words"]:
                    word(d, Word(**w).model_dump())
            except ValueError:
                raise HTTPException(422, "invalid utterance")
        elif action == "cut":
            if not d.get("ready") or not 0 <= b["time"] <= d["duration"]:
                raise HTTPException(409)
            cuts = d.setdefault("cuts", [])
            if not any(x["id"] == b["id"] for x in cuts):
                cuts.append(b)
            return {"id": b["id"]}
        elif action == "mark":
            d["marks"].append(dict(id=uid(), atMs=b["atMs"], note=b["note"]))
        elif action == "end":
            d.update(duration=b["duration"], flags=b["flags"], liveEnded=True)
        elif action == "track":
            d.setdefault("tracking", {}).update(b)
            for field, label in [
                ("low", "low light"),
                ("shift", "possible camera motion"),
            ]:
                if any(v.get(field) for v in b.values()) and label not in d["flags"]:
                    d["flags"].append(label)
        elif action == "resolve":
            if not any(
                w["id"] == b["answer"] and not w.get("withdrawn") for w in d["words"]
            ):
                raise HTTPException(422)
            d["resolved"][b["id"]] = b["answer"]
            d["approved"] = False
        elif action in ["save", "approve"]:
            review = b["review"]
            valid = {w["id"]: w for w in d["words"] if not w.get("withdrawn")}
            if b["versions"] != {k: w["revision"] for k, w in valid.items()}:
                raise HTTPException(409, "refresh")
            for item in review["items"]:
                if not item.get("opportunity"):
                    item["score"] = None
                if item.get("score") and item["score"] not in range(1, 6):
                    raise HTTPException(422)
                for k in ["support", "contra"]:
                    if item.get(k) and item[k] not in valid:
                        raise HTTPException(422)
            schema = [[i["name"], i["criteria"]] for i in review["items"]]
            if not d["history"] or schema != d["history"][-1]:
                d["history"].append(schema)
            d.update(
                review=review, approved=action == "approve", threshold=b["threshold"]
            )
            if d["approved"]:
                if not review.get("approver", "").strip() or sid in running:
                    raise HTTPException(409, "approver / job")
                d["reports"].append(
                    dict(
                        sessionId=sid,
                        title=d["title"],
                        nonverbal=summary(d),
                        version=len(d["reports"]) + 1,
                        approvedAt=int(time.time()),
                        duration=d["duration"],
                        rubricVersion=len(d["history"]),
                        review=review,
                        evidence=list(valid.values()),
                        questions=list(comparisons(d)),
                        quality=sorted(set(d["flags"] + b.get("flags", []))),
                    )
                )
        else:
            raise HTTPException(404)
    if action == "approve":
        notify(sid, "assessment.approved")
    return read(sid)


app.mount("/", StaticFiles(directory="dist", html=True))
if __name__ == "__main__":
    import uvicorn
    from adapters import launch

    with db() as c:
        c.execute("update jobs set status='cancelled' where status='running'")
    launch()
    uvicorn.run(
        app, host="127.0.0.1", port=int(os.getenv("PORT", 3000)), access_log=False
    )
