"""Run on a local server. Portraits should have one visible face. No images leave the browser."""

import base64, glob, os, statistics, sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path="/usr/bin/chromium", args=["--no-sandbox"]
    )
    page = browser.new_page()
    page.goto("http://127.0.0.1:" + os.getenv("PORT", "3160"))
    worker = os.path.basename(glob.glob("dist/assets/vision-*.js")[0])
    for path in sys.argv[1:]:
        results = page.evaluate(
            """async ([worker,str])=>{
          const w=new Worker('/assets/'+worker,{type:'module'});
          const img=await createImageBitmap(new Blob([Uint8Array.from(atob(str),c=>c.charCodeAt(0))]));
          const flip=new OffscreenCanvas(img.width,img.height),c=flip.getContext('2d');
          c.translate(img.width,0); c.scale(-1,1); c.drawImage(img,0,0);
          const out=[];
          for(const neural of [false,true,true,false]){
            const times=[],values=[];
            for(let i=0;i<12;i++){
              const bitmap=await createImageBitmap(i===11?flip:img);
              const t=performance.now();
              const d=await new Promise((resolve,reject)=>{
                w.onerror=reject;w.onmessage=e=>resolve(e.data);
                w.postMessage({bitmap,generation:1,time:i*100,neural,body:false,hands:false},[bitmap]);
              });
              if(d.error||d.gazeError||d.degraded) throw Error('model unavailable');
              if(i>2&&i<11)times.push(performance.now()-t);
              if(i>=10)values.push(d.faces[0]?.gaze);
              d.bitmap.close();
            }
            out.push({neural,times,values})
          }
          w.terminate();img.close();return out
        }""",
            [worker, base64.b64encode(open(path, "rb").read()).decode()],
        )
        for mode in [False, True]:
            rows = [x for x in results if x["neural"] == mode]
            print(
                path,
                mode,
                round(statistics.median(t for row in rows for t in row["times"]), 1),
                "ms",
                rows[-1]["values"],
                flush=True,
            )
    browser.close()
