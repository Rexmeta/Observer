import os, subprocess, time, socket, tempfile, sys, httpx, itertools


def up(port):
    with socket.socket() as s:
        return not s.connect_ex(("127.0.0.1", port))


assert not any(map(up, [3101, 9101, 9102]))
for rest, mcp in itertools.product([0, 1], repeat=2):
    with tempfile.TemporaryDirectory() as tmp:
        env = dict(
            os.environ,
            PORT="3101",
            REST=str(rest),
            MCP="http" if mcp else "off",
            MCP_TOKEN="test",
            REST_KEYS='{"client":"test"}',
            OBSERVER_DATA=tmp,
        )
        proc = subprocess.Popen([sys.executable, "server.py"], env=env)
        try:
            for _ in range(100):
                if up(3101) and (not rest or up(9101)) and (not mcp or up(9102)):
                    break
                time.sleep(0.1)
            assert [up(p) for p in (3101, 9101, 9102)] == [True, bool(rest), bool(mcp)]
            assert httpx.get("http://127.0.0.1:3101/v1/sessions").status_code == 404
            if rest:
                assert (
                    httpx.post(
                        "http://127.0.0.1:9101/v1/sessions", json={"title": "x"}
                    ).status_code
                    == 401
                )
            if mcp:
                assert httpx.post("http://127.0.0.1:9102/mcp").status_code == 401
            print("REST", rest, "MCP", mcp, "PASS", flush=True)
        finally:
            proc.terminate()
            proc.wait(timeout=8)
