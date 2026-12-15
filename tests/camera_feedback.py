"""Run against an isolated Observer instance. Supply the test portrait as argv[1]."""

from playwright.sync_api import sync_playwright
import sys, os, base64

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    page = b.new_page()
    page.goto("http://127.0.0.1:" + os.getenv("PORT", "3170"))
    page.on("pageerror", lambda e: print("ERROR", e))
    data = base64.b64encode(open(sys.argv[1], "rb").read()).decode()
    for record in [False, True]:
        result = page.evaluate(
            """async ([data,record])=>{
      const {startObservation}=await import('/observer-camera.js')
      const img=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))]))
      const c=document.createElement('canvas');c.width=512;c.height=512
      const ctx=c.getContext('2d')
      function draw(){ctx.drawImage(img,0,0,512,512)}
      draw();const interval=setInterval(draw,40)
      const stream=c.captureStream(25)
      const errors=[],samples=[];let blob
      const start=performance.now()
      const stop=await startObservation({consent:true,record,stream,clock:()=>performance.now()-start,send:async batch=>samples.push(...batch.samples),upload:async file=>blob=file,onError:e=>errors.push(String(e))})
      await new Promise(ok=>setTimeout(ok,5300))
      await stop();clearInterval(interval);stream.getTracks().forEach(t=>t.stop())
      window.testRecording=blob;return [samples,blob?.size||0,errors]
    }""",
            [data, record],
        )
        rows, size, errors = result
        print(record, len(rows), size, errors, rows[:1])
        assert (
            not errors
            and (size > 0) == record
            and sum(r["quality"] == "usable" for r in rows) >= 10
        )
        sid = page.request.post(
            page.url + "ui/new", data=dict(title="Observation")
        ).json()
        r = page.request.post(
            page.url + "ui/" + sid + "/observations",
            data=dict(consent=True, samples=rows),
        )
        assert r.ok, r.text()
        if record:
            outcome = page.evaluate(
                """async sid=>{
             const body=new FormData()
             body.append('file',window.testRecording,'test.webm')
             const r=await fetch('/ui/'+sid+'/file',{method:'POST',body})
             if(!r.ok)throw Error(await r.text())
             const job=await r.json()
             for(let i=0;i<100;i++){
              await new Promise(resolve=>setTimeout(resolve,200))
              const data=await (await fetch('/ui/job/'+job)).json()
              if(data.status!=='running')return data
             }
            }""",
                sid,
            )
            assert outcome and outcome["progress"] == 100, outcome
        page.reload()
        page.locator(".recent button").first.click()
        page.get_by_text("검토", exact=True).click()
        page.locator(".nv").first.wait_for()
        page.get_by_placeholder("승인자 이름").fill("Test")
        page.get_by_text("평가 승인").click()
        page.get_by_text("PDF", exact=True).wait_for()
        assert page.locator(".print .nv").count() == 1
        assert page.evaluate(
            """async sid=>{
         const result=await (await fetch('/ui/'+sid)).json()
         const {mountFeedback}=await import('/observer-camera.js')
         const el=document.createElement('div')
         const cleanup=await mountFeedback(el,{observerStatus:'approved',observerSupplement:result.reports.at(-1)})
         await new Promise(r=>setTimeout(r,150))
         const ok=!!el.querySelector('.nv')
         cleanup()
         return ok
        }""",
            sid,
        )
    b.close()
