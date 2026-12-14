import os, subprocess
from playwright.sync_api import sync_playwright

base = "http://127.0.0.1:" + os.getenv("PORT", "3000")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    page = b.new_page()
    page.set_default_timeout(10000)
    page.goto(base)
    page.get_by_text("실시간 분석").first.click()
    page.get_by_text("처리 권한 확인 및 시작").click()
    page.wait_for_selector(".toast:not(.busy)")
    print("camera unavailable PASS")
    for label, vf in [
        ("dark", "scale=180:320,lutrgb=r=0:g=0:b=0"),
        ("multi", "split=2[a][b];[a][b]hstack"),
    ]:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-i",
                "tmp/test.mp4",
                "-vf",
                vf,
                "-an",
                "-threads",
                "2",
                "-t",
                "2",
                "tmp/" + label + ".mp4",
            ],
            check=True,
        )
        page.goto(base)
        page.locator("input[type=file]").set_input_files("tmp/" + label + ".mp4")
        page.get_by_text("처리 권한 확인 및 시작").click()
        page.wait_for_selector("video[src]")
        page.wait_for_timeout(1000)
        page.locator("video").evaluate("v=>v.currentTime=.8")
        page.wait_for_timeout(1500)
        print(label, page.locator(".face").inner_text())
        if label == "dark":
            assert "얼굴 없음" in page.locator(".face").inner_text()
            assert page.locator(".crops canvas").first.evaluate(
                "e=>!e.getContext('2d').getImageData(0,0,e.width,e.height).data.some(x=>x)"
            )
        else:
            assert "얼굴 선택" in page.locator(".face").inner_text()
            page.locator(".overlay").evaluate(
                "el=>el.dispatchEvent(new MouseEvent('click',{clientX:el.getBoundingClientRect().left+el.clientWidth*.25,clientY:el.getBoundingClientRect().top+el.clientHeight*.5}))"
            )
            page.wait_for_timeout(500)
            assert "Landmark tracking" in page.locator(".face").inner_text()
    b.close()
