"""Compare pose tasks without replacing installed weights. Pass full.task and portrait(s)."""

import base64, glob, os, sys, statistics
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path="/usr/bin/chromium", args=["--no-sandbox"]
    )
    for model in ("lite", "full", "full", "lite"):
        page = browser.new_page()
        if model == "full":
            page.route(
                "**/pose_landmarker_lite.task",
                lambda r: r.fulfill(
                    path=sys.argv[1], content_type="application/octet-stream"
                ),
            )
        page.goto("http://127.0.0.1:" + os.getenv("PORT", "3181"))
        worker = os.path.basename(glob.glob("dist/assets/vision-*.js")[0])
        result = page.evaluate(
            """async ([worker,images])=>{
        const w = new Worker('/assets/'+worker,{type:'module'});
        let times=[], valid=0;
        const inputs=await Promise.all(images.map(str=>createImageBitmap(new Blob([Uint8Array.from(atob(str),c=>c.charCodeAt(0))]))));
        for(let i=-4;i<36;i++){
          const bitmap=await createImageBitmap(inputs[Math.abs(i)%inputs.length]);
          const start=performance.now();
          const d=await new Promise((resolve,reject)=>{
            w.onerror=reject; w.onmessage=e=>resolve(e.data);
            w.postMessage({bitmap,time:(i+4)*100,body:true,hands:false,generation:i},[bitmap]);
          });
          if(d.error||d.degraded)throw Error(d.error||"degraded");
          if(i>=0){times.push(performance.now()-start); if(d.shoulder!=null)valid++}
          d.bitmap.close()
        }
        w.terminate();return {times,valid}
        }""",
            [
                worker,
                [base64.b64encode(open(p, "rb").read()).decode() for p in sys.argv[2:]],
            ],
        )
        print(model, statistics.median(result["times"]), result["valid"], flush=True)
        page.close()
    browser.close()
