from playwright.sync_api import sync_playwright, expect
import os

with sync_playwright() as p:
    b = p.chromium.launch(
        executable_path="/usr/bin/chromium",
        args=[
            "--no-sandbox",
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
        ],
    )
    page = b.new_page()
    page.on("pageerror", lambda e: print("ERROR", e, flush=True))
    base = "http://127.0.0.1:" + os.getenv("PORT", "3181") + "/"
    page.goto(base)
    page.evaluate("""()=>{
 const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
 navigator.mediaDevices.getUserMedia=async()=>{
 const stream=await original({video:true})
 const ctx=window.ac=new AudioContext()
 const source=ctx.createOscillator(), gain=ctx.createGain(), out=ctx.createMediaStreamDestination()
 source.type="sawtooth"
 source.frequency.setValueAtTime(145,ctx.currentTime)
 source.frequency.setValueAtTime(235,ctx.currentTime+3)
 gain.gain.value=0.18
 gain.gain.setValueAtTime(0.6,ctx.currentTime+3)
 gain.gain.setValueAtTime(0,ctx.currentTime+5)
 source.connect(gain);gain.connect(out);source.start()
 stream.addTrack(out.stream.getAudioTracks()[0])
 return stream
 }
 }""")
    page.get_by_text("실시간 분석").first.click()
    page.get_by_text("처리 권한 확인 및 시작").click()
    page.wait_for_selector(".hud")
    page.wait_for_timeout(7200)
    page.get_by_label("관찰 기록").click()
    print(page.locator(".hud").inner_text(), flush=True)
    page.get_by_text("종료", exact=True).click()
    page.wait_for_timeout(2000)
    sid = page.request.get(base + "ui/list").json()["list"][0]["id"]
    s = page.request.get(base + "ui/" + sid).json()
    print(s.get("signals"), flush=True)
    assert any(x["kind"] == "pitch" for x in s["signals"])
    assert not s.get("mediaId")
    print("LIVE SIGNAL PASS")
