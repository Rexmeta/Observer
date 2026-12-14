from playwright.sync_api import sync_playwright
import os, numpy as np

base = "http://127.0.0.1:" + os.getenv("PORT", "3000")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    page = b.new_page()
    page.route(
        "**/*", lambda r: r.continue_() if r.request.url.startswith(base) else r.abort()
    )
    page.goto(base)
    page.locator(".recent button").first.click()
    page.wait_for_selector("video[src]")
    page.wait_for_timeout(800)
    page.wait_for_timeout(1200)
    errors = []
    for tm in [
        0.21,
        2.04,
        1.18,
        4.7,
        2.54,
        0.14,
        2.07,
        5.15,
        2.88,
        1.53,
        2.27,
        1.11,
        0.53,
        3.25,
        2.01,
        3.21,
        1.93,
        0.85,
        2.05,
        3.7,
    ]:
        page.locator("video").evaluate(
            """(v,time)=>new Promise(ok=>{v.onseeked=()=>ok(true);v.currentTime=time})""",
            tm,
        )
        page.wait_for_timeout(150)
        value = page.locator(".legend strong").inner_text().split("/")[0]
        errors.append(abs(float(value.split(":")[-1]) - tm) * 1000)
        if tm == 2.04:
            assert page.locator("video").evaluate(
                """v=>{const c=document.createElement('canvas').getContext('2d');c.drawImage(v,0,0);return c.getImageData(5,5,1,1).data[0]>240}"""
            )
    print("20 seeks p95 (ms)", np.percentile(errors, 95))
    assert np.percentile(errors, 95) < 250
    page.keyboard.press("f")
    page.wait_for_timeout(300)
    assert page.evaluate("!!document.fullscreenElement")
    page.keyboard.press("f")
    page.get_by_label("settings").click()
    page.get_by_text("좌우 반전", exact=True).click()
    page.locator(".drawer button").first.click()
    page.wait_for_timeout(1500)
    assert "Landmark tracking" in page.locator(".face").inner_text()
    assert page.locator(".overlay").evaluate(
        "el=>el.getContext('2d').getImageData(0,0,el.width,el.height).data.some(n=>n>0)"
    )
    print("tracking, fullscreen, mirror PASS")
    b.close()
