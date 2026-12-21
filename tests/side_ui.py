"""Pass a clip with a single detected, turned face and visible eyes."""

import os, sys, json
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    p = b.new_page(viewport=dict(width=1440, height=900))
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto("http://127.0.0.1:" + os.getenv("PORT", "3160") + "/")
    p.locator("input[type=file]").set_input_files(sys.argv[1])
    p.get_by_text("처리 권한 확인 및 시작").click()
    p.locator(".resultButton:enabled").wait_for()
    p.locator(".focusbar").get_by_text("정밀 관찰").click()
    p.locator(".focusbar").get_by_text("3D 시선").click()
    v = p.locator("video").first
    v.evaluate("v=>{v.playbackRate=.5;return v.play()}")
    expect(p.locator(".scope .traceLabels").first).not_to_contain_text(
        "—", timeout=20000
    )
    p.wait_for_timeout(1900)
    v.evaluate("v=>v.pause()")
    p.wait_for_timeout(500)
    print(p.locator(".scope").inner_text(), flush=True)
    expect(p.locator(".scope")).to_contain_text("입술 · 제한")
    expect(p.locator(".scope")).to_contain_text("MobileGaze")
    if os.getenv("CAPTURE"):
        p.screenshot(path=os.getenv("CAPTURE"))
    p.locator(".resultButton").click()
    p.get_by_text("전체 영상 분석 및 생성", exact=True).click()
    p.locator(".faceSummary").wait_for(timeout=90000)
    with p.expect_download() as download:
        p.get_by_text("JSON", exact=True).click()
    report = json.loads(download.value.path().read_text())
    assert isinstance(report["gazeRejected"], int)
    data = report["nonverbal"]
    limited = data["facialMetrics"][0]["limited"]
    print(limited, flush=True)
    assert limited["browL"]["count"] > 0
    if "--occluded" in sys.argv:
        assert data["facialMetrics"][0]["handOverlap"] > 0
        assert "lipOpen" not in limited and "gazeYaw" not in limited
    elif "--withheld" in sys.argv:
        assert limited["lipOpen"]["count"] > 0
        assert report["gazeRejected"] == data["sampleCount"]
        assert "gazeYaw" not in limited and "gazePitch" not in limited
    else:
        for key in ["gazeYaw", "gazePitch", "lipOpen"]:
            assert limited[key]["count"] > 0
    assert not errors, errors
    print("SIDE PASS")
    b.close()
