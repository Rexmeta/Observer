"""Run only for a video you are authorized to process."""

import httpx, os, time, sys
from pathlib import Path

file = Path(sys.argv[1])
with httpx.Client(
    base_url="http://127.0.0.1:9101/v1/",
    headers={"Authorization": "Bearer " + os.environ["OBSERVER_TOKEN"]},
    timeout=300,
) as c:
    sid = (
        c.post("sessions", json={"title": file.name})
        .raise_for_status()
        .json()["sessionId"]
    )
    base = f"sessions/{sid}/"
    with file.open("rb") as f:
        media = (
            c.post(base + "media", files={"file": f}, data={"authorized": "true"})
            .raise_for_status()
            .json()
        )
    job = c.post(base + "jobs").raise_for_status().json()["jobId"]
    while True:
        status = c.get("jobs/" + job).raise_for_status().json()
        if status["status"] != "running":
            break
        time.sleep(0.5)
    print(status, media, len(c.get(base + "events").raise_for_status().json()["items"]))
    assert status["status"] == "done"
