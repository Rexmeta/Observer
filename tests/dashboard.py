"""Run against an isolated server with a portrait test clip of at least 6 seconds."""

import os, sys, json
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    page = b.new_page(viewport=dict(width=1366, height=768))
    page.set_default_timeout(30000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    base = "http://127.0.0.1:" + os.getenv("PORT", "3181") + "/"
    page.goto(base)
    page.locator("input[type=file]").set_input_files(sys.argv[1])
    page.get_by_text("처리 권한 확인 및 시작").click()
    page.locator(".resultButton:enabled").wait_for()
    sid = page.request.get(base + "ui/list").json()["list"][0]["id"]
    path = base + "ui/" + sid
    text = ["저는 조금 긴장됩니다.", "전체 5명", "전체 8명", "저는 긴장하지 않습니다."]
    rows = [
        dict(id=str(i), speakerId="A", startMs=i * 1100, endMs=i * 1100 + 1000, text=s)
        for i, s in enumerate(text)
    ]
    assert page.request.post(path + "/words", data={"words": rows}).ok
    page.reload()
    page.locator(".recent button").first.click()
    page.locator("video[src]").wait_for()
    page.wait_for_timeout(2000)
    page.locator("video").evaluate("v=>{v.playbackRate=.5;return v.play()}")
    expect(page.locator(".hud")).to_contain_text("수량·날짜 차이")
    expect(page.locator(".hud")).to_contain_text("감정 표현 변화")
    page.locator("video").evaluate("v=>v.pause()")
    expect(page.locator(".hudQuote")).to_contain_text(text[0])
    expect(page.locator(".hudQuote")).to_contain_text(text[-1])
    page.wait_for_timeout(500)
    if os.getenv("CAPTURE"):
        page.screenshot(path="captures/dashboard.png")
    page.get_by_label("관찰 기록").click()
    with page.expect_download() as dl:
        page.locator(".hudExport").click()
    events = json.loads(dl.value.path().read_text())["events"]
    assert any(x["kind"] == "numbers" and x["time"] == 2200 for x in events)
    page.locator(".hudEvent").filter(has_text="수량·날짜 차이").locator(
        "button"
    ).first.click()
    page.wait_for_timeout(400)
    assert abs(page.locator("video").evaluate("v=>v.currentTime") - 2.2) < 0.15
    assert not errors, errors
    print("DASHBOARD PASS")
