from examples.roleplayx.adapter import session, stream


def test_mock():
    assert session(dict(personaRunId="run"))["externalRunId"] == "run"
    x = dict(
        id=1,
        sequence=1,
        updatedSequence=1,
        generation="g",
        revision=1,
        speaker="participant",
        canonicalText="전체 5명",
        startMs=200,
        endMs=900,
        state="final",
    )
    out = list(
        stream(
            [
                dict(x, state="partial"),
                x,
                x,
                dict(x, state="withdrawn", revision=2, updatedSequence=3),
            ]
        )
    )
    assert len(out) == 2 and out[1]["withdrawn"] and out[0]["startMs"] == 200
