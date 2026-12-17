"""Compare a saved worker bundle with the current build. Supply old.js, old.onnx and portraits."""

import os, sys, base64, glob, statistics
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path="/usr/bin/chromium", args=["--no-sandbox"]
    )
    for path in sys.argv[3:]:
        for bundle in [sys.argv[1], glob.glob("dist/assets/vision-*.js")[0]]:
            page = browser.new_page()
            if bundle == sys.argv[1]:
                page.route(
                    "**/yunet.onnx",
                    lambda r: r.fulfill(
                        path=sys.argv[2], content_type="application/octet-stream"
                    ),
                )
            page.route(
                "**/bench.js",
                lambda r: r.fulfill(path=bundle, content_type="application/javascript"),
            )
            page.goto("http://127.0.0.1:" + os.getenv("PORT", "3160") + "/")
            times, counts = page.evaluate(
                """async str=>{
    const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(str),c=>c.charCodeAt(0))]));
    const w=new Worker('/bench.js',{type:'module'}), times=[],counts=[];
    for(let i=0;i<25;i++){
      const copy=await createImageBitmap(bitmap);
      const start=performance.now();
      const d=await new Promise((ok,fail)=>{w.onmessage=e=>ok(e.data);w.onerror=fail;
       w.postMessage({bitmap:copy,generation:1,time:i*100},[copy])});
      if(d.error||d.degraded)throw Error(d.error||'degraded');
      if(i>=5){times.push(performance.now()-start);counts.push(d.faces.length)}
      d.bitmap.close()
    }
    w.terminate();return [times,counts]
   }""",
                base64.b64encode(open(path, "rb").read()).decode(),
            )
            print(
                path,
                bundle,
                round(statistics.mean(times), 2),
                round(statistics.median(times), 2),
                min(counts),
                max(counts),
                flush=True,
            )
            page.close()
    browser.close()
