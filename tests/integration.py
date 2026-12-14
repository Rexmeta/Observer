import os, subprocess, sys, time, tempfile, threading, hmac, hashlib, json, httpx
from http.server import BaseHTTPRequestHandler, HTTPServer

received = []


class Receiver(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["content-length"]))
        assert hmac.compare_digest(
            self.headers["X-Signature"],
            hmac.new(b"local", body, hashlib.sha256).hexdigest(),
        )
        event = json.loads(body)
        assert event["expires"] >= time.time()
        received.append(event)
        self.send_response(500 if len(received) == 1 else 200)
        self.end_headers()


with (
    HTTPServer(("127.0.0.1", 0), Receiver) as server,
    tempfile.TemporaryDirectory() as tmp,
):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    env = dict(
        os.environ,
        REST="1",
        PORT="3106",
        OBSERVER_TOKEN="token",
        REST_KEYS='{"mock":"token"}',
        OBSERVER_DATA=tmp,
        HOOK_SECRET="local",
        HOOK_URL=f"http://127.0.0.1:{server.server_port}/",
    )
    process = subprocess.Popen([sys.executable, "server.py"], env=env)
    try:
        time.sleep(2)
        subprocess.run(
            [sys.executable, "examples/file_client.py", "tmp/test.mp4"],
            env=env,
            check=True,
        )
        with httpx.Client(base_url="http://127.0.0.1:3106", timeout=15) as client:
            client.get("/")
            sid = client.get("/ui/list").json()["list"][0]["id"]
            url = "/ui/" + sid
            clip = client.get(url + "/clip?at=2000").raise_for_status().content
            assert b"ftyp" in clip[:20]
            d = client.get(url).json()
            client.post(
                url + "/approve",
                json=dict(
                    review={"approver": "reviewer", "items": []},
                    versions={w["id"]: w["revision"] for w in d["words"]},
                    threshold=-40,
                ),
            ).raise_for_status()
            assert (
                httpx.get(
                    "http://127.0.0.1:9101/v1/sessions/" + sid + "/report",
                    headers={"Authorization": "Bearer token"},
                ).json()["version"]
                == 1
            )
            time.sleep(4)
            assert len(received) == 3 and len({x["eventId"] for x in received}) == 2
            print("REST client, MP4, hooks PASS")
    finally:
        process.terminate()
        process.wait()
        server.shutdown()
