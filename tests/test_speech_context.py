from speech_context import timeline, link_events


def line(i, start, end, text, speaker="A", **kw):
    return dict(
        id=i, startMs=start, endMs=end, text=text, speakerId=speaker, revision=1, **kw
    )


def test_question_boundaries():
    q = line("q", 0, 600, "어떤 점이 중요한가요?")
    a = line("a", 700, 1500, "특히 예산입니다.", "B")
    s = timeline([a, q])[1]
    assert s["afterQuestion"]["gapMs"] == 100 and s["cues"]["focus"] == "특히"
    for change in (
        dict(speakerId=None),
        dict(speakerId="A"),
        dict(startMs=3000, endMs=4000),
    ):
        assert "afterQuestion" not in timeline([q, {**a, **change}])[1]
    for text in ("“정말?”이라고 했어요", "What if it fails?"):
        assert "afterQuestion" not in timeline([{**q, "text": text}, a])[1]
    assert "afterQuestion" not in timeline([{**q, "withdrawn": True}, a])[0]


def test_temporal_join_and_revisions():
    words = [
        line("q", 0, 900, "다시 말씀해 주실래요?"),
        line("a", 800, 1300, "예를 들면", "B"),
    ]

    def events(words):
        data = dict(
            tracks=[
                dict(
                    events=[
                        dict(atMs=t, kind="brow", context=list(words))
                        for t in (799, 800, 900, 1300)
                    ]
                )
            ]
        )
        link_events(data, words)
        return data

    data = events(words)
    assert data["speechContext"]["counts"] == dict(aligned=2, overlap=1, missing=1)
    q, overlap, a, missing = data["tracks"][0]["events"]
    assert q["speech"]["doi"] == "10.1098/rsos.241632"
    assert "id" not in overlap["speech"] and "doi" not in missing["speech"]
    assert a["context"][0]["id"] == "a" and "afterQuestion" not in a["speech"]
    changed = events([{**words[0], "revision": 2, "text": "He said no."}])
    s = changed["tracks"][0]["events"][0]["speech"]
    assert s["revision"] == 2 and "reported" in s["cues"] and "doi" not in s


def test_bilingual():
    for text, kind in [
        ("I mean", "correct"),
        ("but not now", "negated"),
        ("대신", "contrast"),
        ("왜냐하면", "reason"),
        ("For example", "example"),
        ("Is that right?", "clarify"),
    ]:
        assert kind in timeline([line("a", 0, 10, text)])[0]["cues"]
