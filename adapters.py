"""Optional loopback integrations. No adapter mounts on the UI port."""

import asyncio, os, time, json, hmac, hashlib, threading
import httpx
from fastapi.security import HTTPBearer
from fastapi import FastAPI, HTTPException, Request, UploadFile, Form, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from core import (
    create,
    upload,
    edit,
    get,
    word,
    events,
    db,
    status,
    start,
    report,
    analyze,
)
from wordmodel import Word
from nonverbal import Batch, ingest, summary


def auth(request: Request, credentials=Depends(HTTPBearer(auto_error=False))):
    keys = json.loads(os.getenv("REST_KEYS", "{}"))
    for user, key in keys.items():
        if key and hmac.compare_digest(
            request.headers.get("authorization", ""), "Bearer " + key
        ):
            return user
    raise HTTPException(401, "invalid token")


rest = FastAPI(title="Observer API", version="1.0")


class New(BaseModel):
    title: str
    sourceSystem: str | None = None
    externalRunId: str | None = None


class Offer(BaseModel):
    sdp: str
    consent: bool


@rest.post("/v1/sessions")
def new(b: New, owner=Depends(auth)):
    key = json.dumps([b.sourceSystem, b.externalRunId]) if b.externalRunId else None
    return dict(sessionId=create(b.title, owner, key))


@rest.post("/v1/sessions/{sid}/observations")
def observations(sid: str, b: Batch, owner=Depends(auth)):
    get(sid, owner)
    return ingest(sid, b, external=True)


@rest.get("/v1/sessions/{sid}/observations")
def observations_preview(sid: str, owner=Depends(auth)):
    d = get(sid, owner)
    if d.get("approved") and d["reports"] and "nonverbal" in d["reports"][-1]:
        snapshot = report(d)
        return dict(
            sessionId=sid,
            approved=True,
            version=snapshot["version"],
            approvedAt=snapshot["approvedAt"],
            nonverbal=snapshot["nonverbal"],
        )
    return dict(sessionId=sid, approved=False, nonverbal=summary(d))


@rest.post("/v1/sessions/{sid}/media")
def media(sid: str, file: UploadFile, authorized: bool = Form(), owner=Depends(auth)):
    get(sid, owner)
    if not authorized:
        raise HTTPException(403)
    return dict(mediaId=upload(sid, file.file))


@rest.post("/v1/sessions/{sid}/utterances")
def transcribe(sid: str, w: Word, owner=Depends(auth)):
    get(sid, owner)
    with edit(sid) as d:
        word(d, w.model_dump())
    return dict(id=w.id)


@rest.post("/v1/sessions/{sid}/jobs")
def jobs(sid: str, owner=Depends(auth)):
    get(sid, owner)
    return dict(jobId=start(sid))


@rest.get("/v1/jobs/{jobId}")
def job(jobId: str, owner=Depends(auth)):
    return status(jobId, owner)


def page(sid, a, b, cursor, limit=500):
    if cursor < 0 or a < 0 or b < a:
        raise HTTPException(422)
    items = [x for x in events(sid) if a <= x["startMs"] <= b]
    return dict(
        items=items[cursor : cursor + limit], cursor=min(len(items), cursor + limit)
    )


@rest.get("/v1/sessions/{sid}/events")
def timeline(
    sid: str,
    request: Request,
    fromMs: int = 0,
    toMs: int = 2**53,
    cursor: int = 0,
    owner=Depends(auth),
):
    get(sid, owner)
    if "text/event-stream" in request.headers.get("accept", ""):

        async def stream():
            seen = {}
            while True:
                items = await asyncio.to_thread(lambda: list(events(sid)))
                for i, x in enumerate(items):
                    if i < cursor or not fromMs <= x["startMs"] <= toMs:
                        continue
                    if seen.get(x["eventId"]) != x["revision"]:
                        seen[x["eventId"]] = x["revision"]
                        yield "id: " + str(i + 1) + "\ndata: " + json.dumps(x) + "\n\n"
                yield ": keepalive\n\n"
                await asyncio.sleep(1)

        return StreamingResponse(stream(), media_type="text/event-stream")
    return page(sid, fromMs, toMs, cursor)


@rest.get("/v1/sessions/{sid}/report")
def approved(sid: str, owner=Depends(auth)):
    return report(get(sid, owner))


peers = set()


@rest.post("/v1/sessions/{sid}/live")
async def live(sid: str, b: Offer, owner=Depends(auth)):
    from aiortc import RTCPeerConnection, RTCSessionDescription, RTCConfiguration
    from aiortc.mediastreams import MediaStreamError
    from av import AudioResampler

    get(sid, owner)
    if not b.consent:
        raise HTTPException(403)
    pc = RTCPeerConnection(RTCConfiguration(iceServers=[]))
    peers.add(pc)

    async def close():
        await pc.close()
        peers.discard(pc)

    async def receive(track):
        res = AudioResampler(format="s16", layout="mono", rate=16000)
        buf = bytearray()
        try:
            while True:
                f = await track.recv()
                if track.kind == "audio":
                    for s in res.resample(f):
                        buf.extend(s.to_ndarray().tobytes())
                    if len(buf) >= 6400:
                        rows = await asyncio.to_thread(analyze, bytes(buf[:6400]))
                        del buf[:6400]
                        with edit(sid) as d:
                            d.setdefault("liveAudio", []).extend(rows)
        except (MediaStreamError, HTTPException):
            await close()

    @pc.on("track")
    def track(t):
        asyncio.create_task(receive(t))

    async def expiry():
        await asyncio.sleep(120)
        await close()

    try:
        await pc.setRemoteDescription(RTCSessionDescription(sdp=b.sdp, type="offer"))
        await pc.setLocalDescription(await pc.createAnswer())
        asyncio.create_task(expiry())
        return dict(type="answer", sdp=pc.localDescription.sdp, expiresIn=120)
    except Exception:
        await close()
        raise HTTPException(422, "offer")


def hooks():
    while True:
        with db() as c:
            batch = c.execute(
                "select id,sid,name,attempt from hooks where state='pending' and next<=?",
                (time.time(),),
            ).fetchall()
        for k, sid, name, n in batch:
            payload = json.dumps(
                dict(eventId=k, sessionId=sid, type=name, expires=int(time.time()) + 60)
            ).encode()
            signature = hmac.new(
                os.environ["HOOK_SECRET"].encode(), payload, hashlib.sha256
            ).hexdigest()
            try:
                r = httpx.post(
                    os.environ["HOOK_URL"],
                    content=payload,
                    headers={
                        "Content-Type": "application/json",
                        "X-Signature": signature,
                    },
                    timeout=5,
                    trust_env=False,
                )
                r.raise_for_status()
                state = "sent"
            except httpx.HTTPError:
                state = "failed" if n >= 4 else "pending"
            with db() as c:
                c.execute(
                    "update hooks set state=?,attempt=?,next=? where id=?",
                    (state, n + 1, time.time() + 2**n, k),
                )
        time.sleep(1)


def launch():
    import uvicorn

    def serve(app, port):
        threading.Thread(
            target=uvicorn.run,
            args=(app,),
            kwargs=dict(host="127.0.0.1", port=port, access_log=False),
            daemon=True,
        ).start()

    if os.getenv("REST") == "1":
        if not os.getenv("REST_KEYS"):
            raise RuntimeError("REST_KEYS")
        serve(rest, 9101)
    if os.getenv("MCP") == "http":
        from tools_mcp import http_app

        serve(http_app(), 9102)
    if os.getenv("HOOK_URL") and os.getenv("HOOK_SECRET"):
        threading.Thread(target=hooks, daemon=True).start()
