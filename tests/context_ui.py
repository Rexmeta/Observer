"""Synthetic interview on a disposable test server."""

import os, json
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path="/usr/bin/chromium", args=["--no-sandbox"]
    )
    page = browser.new_page(viewport={"width": 1366, "height": 820})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    base = "http://127.0.0.1:" + os.getenv("PORT", "3181") + "/"

    page.goto(base)
    def post(path, data):
        r = page.request.post(base + "ui/" + path, data=data)
        assert r.ok, r.text()
        return r.json()

    sid = post("new", dict(title="맥락 테스트")) + "/"
    post(
        sid + "words",
        dict(
            words=[
                dict(
                    id="q",
                    startMs=0,
                    endMs=600,
                    text="무엇이 중요한가요?",
                    speakerId="A",
                ),
                dict(
                    id="a",
                    startMs=700,
                    endMs=1800,
                    text="특히 일정이 중요합니다.",
                    speakerId="B",
                ),
            ]
        ),
    )
    post(
        sid + "observations",
        dict(
            consent=True,
            samples=[
                dict(
                    time=i * 200,
                    track=1,
                    quality="usable",
                    brow=35 if 4 <= i <= 6 else 25,
                    mouth=10,
                    tilt=0,
                )
                for i in range(15)
            ],
            signals=[dict(time=1000, track=1, kind="brow", base=25, value=35)],
        ),
    )
    post(sid + "end", dict(duration=3000, flags=[]))
    page.goto(base)
    page.locator(".recent button").first.click()
    expect(page.locator(".hud")).to_contain_text("강조 표현")
    page.locator(".resultButton").click()
    page.get_by_text("저장된 관찰로 생성", exact=True).click()
    body = page.locator(".resultBody")
    for text in [
        "직전 질문",
        "100 ms",
        "강조 표현",
        "초점을",
        "Chu",
        "Gabriel",
        "단일 발화",
    ]:
        expect(body).to_contain_text(text, timeout=5000)
    with page.expect_download() as event:
        page.get_by_text("JSON", exact=True).click()
    data = json.loads(event.value.path().read_text())
    assert (
        data["nonverbal"]["tracks"][0]["events"][0]["speech"]["afterQuestion"]["id"]
        == "q"
    )
    assert len(page.pdf(format="A4")) > 10000
    assert not errors, errors
    print("CONTEXT PASS")
    browser.close()
