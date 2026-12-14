import os
from playwright.sync_api import sync_playwright

base = "http://127.0.0.1:" + os.getenv("PORT", "3000")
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
    page.set_default_timeout(15000)
    page.on("pageerror", lambda e: print("ERROR", e))
    page.goto(base)
    page.get_by_text("실시간 분석").first.click()
    page.get_by_text("처리 권한 확인 및 시작").click()
    page.wait_for_selector(".badge")
    page.wait_for_timeout(7400)
    import numpy as np

    times = page.evaluate(
        """performance.getEntriesByType("resource").filter(x=>x.name.includes("/ui/audio")).map(x=>x.duration+200)"""
    )
    print("200 ms + audio request p95", np.percentile(times, 95))
    print(
        "STT requests",
        page.evaluate(
            """performance.getEntriesByType("resource").filter(x=>x.name.includes("/ui/stt")).map(x=>x.duration)"""
        ),
    )
    print(
        page.locator(".legend").inner_text(),
        page.locator(".face").inner_text(),
        page.locator(".stats").inner_text(),
    )
    assert page.locator("video").evaluate("v=>v.srcObject.active")
    assert "dBFS" in page.locator(".stats").inner_text()
    page.get_by_text("종료", exact=True).click()
    page.wait_for_timeout(2000)
    assert page.locator("video").evaluate("v=>!v.srcObject")
    s = page.request.get(base + "/ui/list").json()["list"][0]["id"]
    assert not page.request.get(base + "/ui/" + s).json().get("mediaId")
    print("live off PASS", s)
    page.goto(base)
    page.get_by_text("실시간 분석").first.click()
    page.locator("input[type=checkbox]").check()
    page.get_by_text("처리 권한 확인 및 시작").click()
    page.wait_for_timeout(3200)
    page.get_by_text("종료", exact=True).click()
    page.wait_for_selector("video[src]", timeout=30000)
    print("recording PASS", page.locator("video").evaluate("v=>v.duration"))
    b.close()
