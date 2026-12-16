"""Run against an isolated server with a portrait test clip of at least 6 seconds."""

import os, sys, json
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.getenv("CHROME_BIN", "/usr/bin/chromium"), args=["--no-sandbox"])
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
    expect(page.locator(".hud")).to_contain_text("수량·날짜 차이", timeout=20000)
    expect(page.locator(".hud")).to_contain_text("감정 표현 변화", timeout=20000)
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
    lane = page.get_by_label("파형 마커")
    lane.select_option("dialogue")
    mark = page.locator('.eventMark[title*="수량·날짜 차이"]')
    expect(mark).to_have_count(1)
    mark.click()
    pair = page.locator(".hud.history .quoteRow")
    expect(pair).to_have_count(2)
    for i, target in [(0, 1.1), (1, 2.2)]:
        pair.nth(i).locator("button").first.click()
        page.wait_for_function("t=>Math.abs(document.querySelector('video').currentTime-t)<0.15", arg=target)
        expect(pair.nth(i)).to_have_attribute("data-active", "true")
    switch = page.get_by_label("관찰창 위치 전환")
    switch.click()
    expect(page.locator(".hud.dockLeft")).to_have_count(1)
    switch.click()
    if os.getenv("CAPTURE"):
        page.wait_for_timeout(750)
        page.screenshot(path="captures/compare.png")
    for width, height in [(390,844),(1920,1080),(1366,768)]:
        page.set_viewport_size(dict(width=width, height=height))
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        expect(lane).to_be_visible()
    pair.last.locator(".contextPlay").click()
    page.wait_for_function("()=>!document.querySelector('video').paused")
    assert page.locator("video").evaluate("v=>v.currentTime") < 1
    page.locator("video").evaluate("v=>v.pause()")
    lane.select_option("audio")
    expect(mark).to_have_count(0)
    lane.select_option("motion")
    expect(mark).to_have_count(0)
    fixed = dict(rows[2], revision=2, text="전체 5명")
    assert page.request.post(path + "/words", data={"words":[fixed]}).ok
    page.reload()
    page.locator(".recent button").first.click()
    lane.select_option("dialogue")
    expect(page.locator('.eventMark[title*="감정 표현 변화"]')).to_have_count(1)
    expect(mark).to_have_count(0)
    assert not errors, errors
    print("DASHBOARD PASS")
