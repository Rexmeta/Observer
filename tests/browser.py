from playwright.sync_api import sync_playwright
import sys, os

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
    page = b.new_page(viewport=dict(width=1366, height=768))
    page.on("pageerror", lambda e: print("ERROR", e))
    page.on(
        "console",
        lambda m: (
            print(m.type, m.text[:220]) if m.type in ("error", "warning") else None
        ),
    )
    page.route(
        "**/*", lambda r: r.continue_() if r.request.url.startswith(base) else r.abort()
    )
    page.goto(base)
    page.set_default_timeout(12000)
    page.wait_for_timeout(500)
    page.screenshot(path="captures/home.png")
    if len(sys.argv) > 1:
        page.locator("input[type=file]").set_input_files(sys.argv[1])
        page.get_by_text("처리 권한 확인 및 시작").click()
        page.wait_for_selector("video[src]", timeout=45000)
        page.wait_for_timeout(4000)
    else:
        page.locator(".recent button").first.click()
    page.wait_for_timeout(1600)
    print(page.locator("body").inner_text()[:500])
    page.screenshot(path="tmp/debug.png")
    page.get_by_text("전사", exact=True).click()
    page.locator("input[type=file]").set_input_files(
        dict(
            name="test.srt",
            mimeType="text/plain",
            buffer="1\n00:00:00,000 --> 00:00:02,800\n영상과 음성의 동기화를 확인합니다.\n".encode(),
        )
    )
    page.wait_for_timeout(500)
    page.locator(".drawer .row button").first.click()
    page.get_by_label("speed").select_option("2")
    page.get_by_label("Play", exact=True).click()
    page.wait_for_timeout(680)
    page.get_by_label("Play", exact=True).click()
    print("played", page.locator("video").evaluate("v=>v.currentTime"))
    page.get_by_label("speed").select_option("1")
    page.locator(".wave").click(position={"x": 115, "y": 39})
    page.wait_for_timeout(1200)
    print(
        "seek",
        page.locator("video").evaluate("v=>v.currentTime"),
        page.locator("body").inner_text()[:400],
    )
    for w, h in [(1366, 768), (1920, 1080), (390, 844)]:
        page.set_viewport_size(dict(width=w, height=h))
        page.wait_for_timeout(550)
        print(
            w,
            [
                page.locator(x).bounding_box()
                for x in [".screen", ".overlay", ".wave", ".controls"]
            ],
        )
        page.screenshot(path=f"captures/{w}.png", full_page=True)
    page.get_by_text("검토", exact=True).click()
    page.get_by_placeholder("승인자 이름").fill("테스트 평가자")
    page.get_by_text("평가 승인").click()
    page.get_by_text("PDF", exact=True).wait_for()
    page.pdf(path="/tmp/test.pdf")
    with page.expect_download() as dl:
        page.get_by_text("JSON", exact=True).click()
    print(dl.value.suggested_filename)
    b.close()
