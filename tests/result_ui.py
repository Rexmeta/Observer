"""Use an isolated instance, a portrait fixture, and optionally a public video URL."""

import os, sys, json
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    page = b.new_page(viewport={"width": 1366, "height": 810})
    page.set_default_timeout(60000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on(
        "response",
        lambda r: (
            print(r.status, r.url, r.text()[:200], flush=True)
            if r.status >= 400 and "/ui/" in r.url
            else None
        ),
    )
    root = "http://127.0.0.1:" + os.getenv("PORT", "3190") + "/"
    for path in sys.argv[1:]:
        page.goto(root)
        url = path.startswith("http")
        if url:
            page.get_by_label("영상 링크").fill(path)
            page.get_by_text("링크 분석", exact=True).click()
        else:
            page.locator("input[type=file]").set_input_files(path)
        page.get_by_text("처리 권한 확인 및 시작").click()
        page.locator(".resultButton").click()
        page.get_by_text("전체 영상 분석 및 생성", exact=True).click()
        page.locator(".resultBody").wait_for(timeout=120000)
        print(page.locator(".resultStats").inner_text(), flush=True)
        with page.expect_download() as event:
            page.get_by_text("JSON", exact=True).click()
        data = json.loads(event.value.path().read_text())
        assert data["nonverbal"]["sampleCount"] == data["expected"] > 0
        if not url:
            assert data["nonverbal"]["usable"] >= 10
            if os.getenv("CHECK_FACE"):
                full = data["nonverbal"]["facialMetrics"][0]["full"]
                assert all(
                    full[k]["count"] >= 10
                    for k in (
                        "eyeL",
                        "eyeR",
                        "browL",
                        "browR",
                        "cornerL",
                        "cornerR",
                        "yaw",
                        "pitch",
                        "roll",
                    )
                )
                expect(page.locator(".faceSummary")).to_contain_text("Yaw")
        assert len(page.pdf(format="A4")) > 10000
        if os.getenv("CAPTURE") and not url:
            page.locator(".movementRanges").first.wait_for()
            page.screenshot(path="captures/result.png")
            page.pdf(path="../work/result.pdf", format="A4")
        page.reload()
        page.locator(".recent button").first.click()
        page.locator(".resultButton").click()
        expect(page.locator(".resultBody")).to_contain_text(data["title"])
        print("PASS", data["title"], flush=True)
    assert not errors, errors
