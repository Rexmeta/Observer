import os, sys
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    page = b.new_page()
    page.goto("http://127.0.0.1:" + os.getenv("PORT", "3170") + "/")
    page.locator("input[type=file]").set_input_files(sys.argv[1])
    page.get_by_text("처리 권한 확인 및 시작").click()
    page.wait_for_selector("video[src]")
    page.wait_for_timeout(2000)
    page.get_by_text("전사", exact=True).click()
    page.locator("input[type=file]").set_input_files(
        dict(
            name="repeat.srt",
            mimeType="text/plain",
            buffer="1\n00:00:02,000 --> 00:00:04,000\n다시 다시 회의록을 확인합니다.\n".encode(),
        )
    )
    page.wait_for_timeout(500)
    page.locator(".drawer .row button").first.click()
    page.locator("video").evaluate("v=>{v.playbackRate=0.5;return v.play()}")
    page.locator(".cue").wait_for(timeout=15000)
    page.locator("video").evaluate("v=>v.pause()")
    page.locator(".cue").click()
    expect(page.locator(".cutView h1")).to_have_text("표현 반복")
    expect(page.locator(".cutView aside")).to_contain_text("POSSIBLE MEANING")
    expect(page.locator(".cutEvidence")).to_contain_text("자료 대조")
    page.locator(".cutEvidence summary").click()
    expect(page.locator(".research").first).to_contain_text("0.49")
    page.wait_for_timeout(500)
    page.screenshot(path="captures/evidence.png")
    print("AUTO PASS")
