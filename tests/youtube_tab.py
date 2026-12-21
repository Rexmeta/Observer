"""Use an isolated server and Chromium. The media site is a local test fixture.
Only this disposable test browser auto-selects the tab with the fixture title.
"""

import os
import sys
from playwright.sync_api import sync_playwright, expect

base = "http://127.0.0.1:" + os.getenv("PORT", "3178") + "/"
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path="/usr/bin/chromium",
        ignore_default_args=["--mute-audio"],
        args=[
            "--no-sandbox",
            "--auto-select-tab-capture-source-by-title=ObserverFixture",
            "--autoplay-policy=no-user-gesture-required",
        ],
    )
    ctx = browser.new_context(viewport={"width": 1366, "height": 768})

    def fixture(route):
        if route.request.url.endswith("/video.mp4"):
            return route.fulfill(path=sys.argv[1], content_type="video/mp4")
        route.fulfill(
            content_type="text/html",
            body='<title>ObserverFixture</title><style>body{margin:0;background:black}video{width:100vw;height:100vh}</style><video autoplay loop src="/video.mp4"></video>',
        )

    ctx.route("https://www.youtube.com/**", fixture)
    p = ctx.new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on(
        "request",
        lambda r: (
            errors.append("unexpected file import")
            if r.url == base + "ui/import"
            else None
        ),
    )
    p.add_init_script(
        """navigator.mediaDevices.getUserMedia=()=>{throw Error("unexpected camera or microphone request")}"""
    )
    for mode in ("shared-audio", "silent", "record"):
        p.goto(base)
        p.get_by_label("영상 링크").fill("https://youtu.be/aqz-KE-bpKQ?si=private&t=45")
        with ctx.expect_page() as info:
            p.get_by_text("YouTube 열기 ↗", exact=True).click()
        target = info.value
        target.wait_for_selector("video")
        assert target.url == "https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=45"
        target.wait_for_function('document.querySelector("video").currentTime>0')
        p.bring_to_front()
        if mode == "record":
            p.locator(".dialog input[type=checkbox]").check()
        if mode == "silent":
            p.evaluate("""()=>{const get=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices)
        navigator.mediaDevices.getDisplayMedia=options=>get({...options,audio:false})}""")
        share = p.get_by_text("권한 확인 및 탭 공유", exact=True)
        if mode == "shared-audio":
            # Simulate dismissal, then retry with Chromium's real tab stream.
            before = len(p.request.get(base + "ui/list").json()["list"])
            p.evaluate("""()=>{const get=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices)
          navigator.mediaDevices.getDisplayMedia=async()=>{navigator.mediaDevices.getDisplayMedia=get;throw new DOMException('cancel','NotAllowedError')}}""")
            share.click()
            expect(p.locator("button.toast")).to_contain_text("공유가 취소")
            assert before == len(p.request.get(base + "ui/list").json()["list"])
            p.locator("button.toast").click()
            if os.getenv("CAPTURE"):
                p.screenshot(path="captures/youtube-tab.png")
        share.click()
        p.locator(".hud").wait_for()
        assert p.locator(".screen video").evaluate(
            'v=>getComputedStyle(v).transform==="none" && v.srcObject.getVideoTracks()[0].getSettings().displaySurface==="browser"'
        )
        expect(p.locator(".focusbar")).to_contain_text("P1", timeout=30000)
        if mode == "silent":
            expect(p.locator(".badge")).to_contain_text("영상만")
            p.get_by_text("종료", exact=True).click()
        else:
            p.wait_for_function(
                """()=>parseFloat(document.querySelector(".stats b:last-child")?.textContent)>-60""",
                timeout=20000,
            )
            p.locator(".focusbar").get_by_text("정밀 관찰").click()
            p.wait_for_function(
                """()=>/[-0-9]+[.][0-9] dBFS/.test(document.querySelector(".scope")?.innerText)""",
                timeout=15000,
            )
            p.wait_for_timeout(2400)
            target.close()
        p.locator(".resultButton:enabled").wait_for(timeout=60000)
        if not target.is_closed():
            target.close()
        sid = p.request.get(base + "ui/list").json()["list"][0]["id"]
        data = p.request.get(base + "ui/" + sid).json()
        assert data["sourceType"] == "youtube-tab" and "private" not in data["title"]
        assert data["duration"] > 0
        assert any(row["quality"] == "usable" for row in data["observations"].values())
        assert bool(data.get("mediaId")) == (mode == "record")
        if mode == "record":
            assert data["ready"] and data["audio"]
            # Audio extraction continues after the video becomes playable.
            for _ in range(100):
                data = p.request.get(base + "ui/" + sid).json()
                if p.request.get(base + "ui/" + sid + "/samples").json():
                    data = p.request.get(base + "ui/" + sid).json()
                    break
                p.wait_for_timeout(100)
        if mode == "silent":
            assert "no tab audio" in data["flags"]
        known = [r for r in data["observations"].values() if r.get("voice") is not None]
        assert bool(known) == (mode != "silent")
        p.locator(".resultButton").click()
        p.get_by_text("저장된 관찰로 생성", exact=True).click()
        expect(p.locator(".resultBody")).to_contain_text("YouTube")
        print(mode, "PASS", data["duration"], flush=True)
    assert not errors, errors
    browser.close()
