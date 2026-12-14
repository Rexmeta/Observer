"""Mock boundary only. Confirm host fields and time base before production use."""


def session(run):
    return dict(
        title="Interview", sourceSystem="roleplayx", externalRunId=run["personaRunId"]
    )


def utterance(x):
    if x["state"] not in ("final", "corrected", "withdrawn"):
        return None
    return dict(
        id=str(x["generation"]) + "/" + str(x["id"]),
        revision=x["revision"],
        speakerId=x["speaker"],
        text=x["canonicalText"],
        startMs=x["startMs"],
        endMs=x["endMs"],
        withdrawn=x["state"] == "withdrawn",
    )


def stream(events):
    latest = {}
    for x in sorted(events, key=lambda x: (x["sequence"], x["updatedSequence"])):
        w = utterance(x)
        if w and w["revision"] > latest.get(w["id"], 0):
            latest[w["id"]] = w["revision"]
            yield w
