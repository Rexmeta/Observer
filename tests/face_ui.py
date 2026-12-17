"""On an isolated server, pass a clear frontal video fixture."""

import os, sys
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    p = b.new_page(viewport=dict(width=1366, height=820))
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto("http://127.0.0.1:" + os.getenv("PORT", "3183") + "/")
    p.locator("input[type=file]").set_input_files(sys.argv[1])
    p.get_by_text("처리 권한 확인 및 시작").click()
    p.locator(".resultButton:enabled").wait_for()
    p.locator("video").first.evaluate("v=>v.play()")
    p.locator(".hud .faceReadout").wait_for(timeout=15000)
    p.wait_for_timeout(1200)
    p.locator("video").first.evaluate("v=>v.pause()")
    p.get_by_text("+ 관찰 컷", exact=True).click()
    for label in ["눈 열림 좌우차", "눈썹 높이 좌우차", "입꼬리 높이 좌우차"]:
        p.locator(".modes").get_by_text(label, exact=True).click()
        expect(p.locator(".freeze canvas")).to_have_css("opacity", "1")
        expect(p.locator(".curve")).to_contain_text("LEFT − RIGHT")
        expect(p.locator(".cutView .faceReadout")).to_contain_text("Yaw")
    p.get_by_label("Close", exact=True).click()
    p.locator(".resultButton").click()
    p.get_by_text("전체 영상 분석 및 생성", exact=True).click()
    p.locator(".faceSummary").wait_for(timeout=120000)
    expect(p.locator(".faceSummary")).to_contain_text("눈 열림")
    if os.getenv("CAPTURE"):
        p.locator(".faceSummary").screenshot(path="captures/facial.png")
    assert not errors, errors
    print("Face overlays, cuts and full report PASS")
    b.close()
