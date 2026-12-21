"""On an isolated instance, use tests/fixture.sh's frontal test clip."""

import json, os, re, sys
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    p = b.new_page(viewport=dict(width=1440, height=900))
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto("http://127.0.0.1:" + os.getenv("PORT", "3185") + "/")
    p.locator("input[type=file]").set_input_files(sys.argv[1])
    p.get_by_text("처리 권한 확인 및 시작").click()
    p.locator(".resultButton:enabled").wait_for()
    p.locator(".focusbar").get_by_text("정밀 관찰").click()
    v = p.locator("video").first
    v.evaluate("v=>{v.playbackRate=0.5;return v.play()}")
    expect(p.locator(".scope .traceLabels").first).not_to_contain_text(
        "—", timeout=15000
    )
    p.locator(".scopeStrip button").nth(1).wait_for(timeout=15000)
    p.wait_for_timeout(950)
    v.evaluate("v=>v.pause()")
    p.wait_for_timeout(450)
    assert p.locator(".screen").bounding_box()["height"] > 450
    assert p.locator(".scopeStrip button").count() >= 2
    if os.getenv("CAPTURE"):
        p.screenshot(path="captures/scope.png")
    center = p.get_by_text("정면 보정", exact=True)
    expect(center).to_be_enabled()
    center.click()
    p.get_by_text("보정 해제", exact=True).click()
    p.wait_for_timeout(300)
    toggle = p.locator(".focusbar").get_by_text("시선 방향")
    expect(toggle).to_have_attribute("aria-pressed", "true")
    layer = p.locator("canvas.overlay")
    before_layer = layer.evaluate("c => c.toDataURL()")
    toggle.click()
    expect(toggle).to_have_attribute("aria-pressed", "false")
    p.wait_for_function(
        "prev => document.querySelector('canvas.overlay').toDataURL() !== prev",
        arg=before_layer,
    )
    toggle.click()
    expect(toggle).to_have_attribute("aria-pressed", "true")
    p.wait_for_function(
        "prev => document.querySelector('canvas.overlay').toDataURL() === prev",
        arg=before_layer,
    )
    p.locator(".focusbar").get_by_text("확대", exact=True).click()
    expect(p.locator(".focusbar")).to_contain_text("전체")
    p.locator(".focusbar").get_by_text("전체", exact=True).click()
    print(p.locator(".scope").inner_text(), flush=True)
    expect(p.locator(".scope .traceLabels").first).not_to_contain_text("—")
    p.locator(".scope summary").click()
    p.locator(".scope").get_by_text("오른눈", exact=True).click()
    p.locator(".scope").get_by_text("2×", exact=True).click()
    p.locator(".scope").get_by_text("눈 반전", exact=True).click()
    p.get_by_label("밝기 측정선").fill("40")
    expect(p.locator(".scope details polyline")).to_have_attribute(
        "points", re.compile(r".{100,}")
    )
    p.locator(".scope summary").click()
    graph = p.locator(".scope>.trace").first
    w = graph.bounding_box()["width"]
    before = v.evaluate("v=>v.currentTime")
    graph.click(position={"x": w * 0.8, "y": 20})
    p.wait_for_timeout(500)
    assert abs(v.evaluate("v=>v.currentTime") - before + 1) < 0.4
    p.get_by_label("정밀 관찰 닫기").click()
    p.locator(".resultButton").click()
    p.get_by_text("전체 영상 분석 및 생성", exact=True).click()
    p.locator(".mouthAudio").wait_for(timeout=100000)
    with p.expect_download() as download:
        p.get_by_text("JSON", exact=True).click()
    data = json.loads(download.value.path().read_text())["nonverbal"]
    print(data["mouthAudio"], flush=True)
    assert data["mouthAudio"][0]["pairs"] > 0
    assert data["facialMetrics"][0]["full"]["irisX"]["count"] > 0
    assert not errors, errors
    print("SCOPE PASS")
    b.close()
