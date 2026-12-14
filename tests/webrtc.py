import os, tempfile, asyncio

os.environ["OBSERVER_DATA"] = tempfile.mkdtemp()
from core import create, get
from adapters import live, Offer, peers
from aiortc import (
    RTCPeerConnection,
    RTCConfiguration,
    RTCSessionDescription,
    AudioStreamTrack,
    VideoStreamTrack,
)


async def test():
    s = create("rtc", "user")
    pc = RTCPeerConnection(RTCConfiguration(iceServers=[]))
    pc.addTrack(AudioStreamTrack())
    pc.addTrack(VideoStreamTrack())
    await pc.setLocalDescription(await pc.createOffer())
    r = await live(s, Offer(sdp=pc.localDescription.sdp, consent=True), "user")
    await pc.setRemoteDescription(RTCSessionDescription(type="answer", sdp=r["sdp"]))
    await asyncio.sleep(1.4)
    assert len(get(s)["liveAudio"]) >= 20
    await pc.close()
    for p in list(peers):
        await p.close()
    print("RTC PASS")


asyncio.run(test())
