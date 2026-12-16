import os
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    page = b.new_page()
    root = "http://127.0.0.1:" + os.getenv("PORT", "3170") + "/"
    page.goto(root)
    sid = page.request.post(
        root + "ui/new", data=dict(title="테스트 · 모의 발화")
    ).json()

    def post(path, data):
        r = page.request.post(root + "ui/" + sid + "/" + path, data=data)
        assert r.ok, r.text()

    words = [
        dict(
            id=str(i),
            revision=1,
            speakerId="guest",
            startMs=i * 1200,
            endMs=i * 1200 + 1100,
            text="저는 조금 긴장됩니다." if i < 5 else "제가 하겠습니다.",
        )
        for i in range(10)
    ]
    rows = [
        dict(
            time=i * 1200 + j * 200,
            track=1,
            quality="usable",
            tilt=9 if i < 4 else 0,
            brow=20,
            mouth=6,
        )
        for i in range(10)
        for j in range(5)
    ]
    post("observations", dict(consent=True, samples=rows))
    post("words", dict(words=words))
    page.reload()
    page.locator(".recent button").first.click()
    page.get_by_text("검토", exact=True).click()
    expect(page.locator(".evidence").first).to_contain_text("φ 0.82")
    expect(page.locator(".evidence").first).to_contain_text("0.79 ~ 1.00")
    page.get_by_placeholder("승인자 이름").fill("Test")
    page.get_by_text("평가 승인").click()
    expect(page.locator(".print .evidence")).to_contain_text("φ 0.82")
    print("REPORT PASS")
