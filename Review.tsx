import { Feedback } from "./Feedback";
import React, { useState } from "react";
import { tr as t, api, clock, download, id } from "./shared";
import { X, Plus, Check, FileDown } from "lucide-react";
const question = t(
  "두 발언의 기준 시점과 포함 범위를 설명해 주시겠어요?",
  "What period and scope does each statement cover?",
);
const labels = [
  t("경청", "Listening"),
  t("문제 정의", "Problem definition"),
  t("대안 제시", "Alternatives"),
  t("실행 합의", "Agreement"),
];
export function initial(d: any) {
  return d.review.items
    ? d.review
    : {
        items: labels.map((name, i) => ({
          name,
          criteria: [
            t("상대의 말을 요약하고 확인", "Summarize and confirm"),
            t("원인과 영향을 구분", "Identify cause and impact"),
            t("비교 가능한 대안 제시", "Present comparable options"),
            t(
              "1 조치 미제시 · 3 조치와 담당자 · 5 기한, 확인 방법과 동의 포함",
              "1 No action · 3 Action and owner · 5 Deadline, verification and consent",
            ),
          ][i],
        })),
      };
}
function parseTime(s: string) {
  return Math.round(
    s
      .replace(",", ".")
      .split(":")
      .reduce((a, x) => a * 60 + Number(x), 0) * 1000,
  );
}
export function Review({
  tab,
  analyzing,
  flushObservations,
  close,
  d,
  setD,
  at,
  seek,
  review,
  setReview,
  flags,
  threshold,
  rows,
}: any) {
  const [nv, setNv] = useState<any>();
  React.useEffect(() => {
    if (tab === "review") api(d.id + "/observations").then(setNv);
  }, [tab, d.words]);
  const [version, setVersion] = useState(-1),
    [draft, change] = useState<any>({}),
    [pair, select] = useState(["", ""]);
  const [check, checkSet] = useState(localStorage.crosscheck === "1");
  const words = d.words.filter((w: any) => !w.withdrawn);
  const report = d.reports.at(version);
  const send = async (action: string, data: any) => {
    const result = await api(d.id + "/" + action, data);
    setD(result);
    if (action === "words") {
      change({});
      setReview(initial(result));
    }
  };
  const save = (approve = false) =>
    flushObservations()
      .then(() =>
        send(approve ? "approve" : "save", {
          review,
          threshold,
          flags,
          versions: Object.fromEntries(
            words.map((x: any) => [x.id, x.revision]),
          ),
        }),
      )
      .then(() => {
        setVersion(-1);
        if (!approve) close();
      });
  const update = (obj: any) => setReview({ ...review, ...obj });
  const field = (k: string, text: string) => (
    <label>
      {text}
      <textarea
        value={review[k] || ""}
        onChange={(e) => update({ [k]: e.target.value })}
      />
    </label>
  );
  const options = (val: string, fn: any, hint: string) => (
    <select value={val || ""} onChange={(e) => fn(e.target.value)}>
      <option value="">{hint}</option>
      {words.map((w: any) => (
        <option key={w.id} value={w.id}>
          {clock(w.startMs)} {w.text}
        </option>
      ))}
    </select>
  );
  async function load(file: File) {
    const items = (await file.text())
      .replace(/\r/g, "")
      .split(/\n\s*\n/)
      .flatMap((block) => {
        const match = block.match(/([\d:.,]+) --> ([\d:.,]+).*\n([\s\S]+)/);
        return match
          ? [
              {
                id: id(),
                startMs: parseTime(match[1]),
                endMs: parseTime(match[2]),
                text: match[3].trim(),
                revision: 1,
              },
            ]
          : [];
      });
    if (!items.length) throw Error("SRT / VTT");
    await send("words", { words: items });
  }
  function entry(w: any) {
    const v = draft[w.id] || w,
      edit = (obj: any) => change({ ...draft, [w.id]: { ...v, ...obj } });
    return (
      <fieldset key={w.id}>
        <div className="row">
          <button
            onClick={() => {
              seek(w.startMs);
              close();
            }}
          >
            {clock(w.startMs)}
          </button>
          <input
            placeholder={t("화자", "Speaker")}
            value={v.speakerId || ""}
            onChange={(e) => edit({ speakerId: e.target.value })}
          />
          <input
            placeholder={t("질문 맥락", "Context")}
            value={v.context || ""}
            onChange={(e) => edit({ context: e.target.value })}
          />
        </div>
        <div className="row">
          {["startMs", "endMs"].map((k) => (
            <label key={k}>
              {k}
              <input
                type="number"
                value={v[k]}
                onChange={(e) => edit({ [k]: +e.target.value })}
              />
            </label>
          ))}
        </div>
        <textarea
          placeholder={t("발화 원문", "Transcript")}
          value={v.text}
          onChange={(e) => edit({ text: e.target.value })}
        />
        <button
          disabled={!v.text}
          onClick={() =>
            send("words", {
              words: [
                {
                  ...v,
                  id: w.id === "new" ? id() : w.id,
                  revision: w.revision + 1,
                },
              ],
            })
          }
        >
          {t("확정", "Confirm")} v{w.revision + 1}
        </button>
        {w.revision > 0 && (
          <button
            onClick={() =>
              send("words", {
                words: [{ ...w, withdrawn: true, revision: w.revision + 1 }],
              })
            }
          >
            {t("철회", "Withdraw")}
          </button>
        )}
      </fieldset>
    );
  }
  return (
    <div className="shade">
      <article className="drawer">
        <div className="row">
          <h2>
            {tab === "text"
              ? t("전체 전사", "Transcript")
              : t("검토 및 평가", "Review")}
          </h2>
          <button onClick={close}>
            <X />
          </button>
        </div>
        {tab === "text" ? (
          <>
            <input
              type="file"
              accept=".srt,.vtt"
              onChange={(e) => e.target.files?.[0] && load(e.target.files[0])}
            />
            <p>{t("새 발화 · 시각 단위 ms", "New utterance · time in ms")}</p>
            {entry({
              id: "new",
              startMs: at,
              endMs: at + 3000,
              text: "",
              revision: 0,
            })}
            {words.map(entry)}
          </>
        ) : (
          <>
            <Feedback
              data={nv}
              seek={(ms: number) => {
                close();
                seek(ms);
              }}
            />
            <h3>{t("발언 대조", "Compare statements")}</h3>
            {pair.map((p, i) => (
              <div key={i}>
                {options(
                  p,
                  (v: string) => select(pair.map((x, j) => (i === j ? v : x))),
                  t("발화 선택", "Choose statement"),
                )}
                {words.find((w: any) => w.id === p)?.text}
              </div>
            ))}
            <label>
              <input
                type="checkbox"
                checked={check}
                onChange={(e) => {
                  checkSet(e.target.checked);
                  localStorage.crosscheck = e.target.checked ? "1" : "0";
                }}
              />
              {t(
                "진술 불일치 탐지 · 수량과 날짜",
                "Check quantities and dates",
              )}
            </label>
            {check && (
              <p>
                {t(
                  "같은 화자와 맥락의 발언에서 발견한 차이입니다. 차이만으로 거짓말 여부를 판단할 수 없습니다.",
                  "Differences in matched statements do not establish deception.",
                )}{" "}
                · {d.pairs.length}
              </p>
            )}
            {check &&
              d.pairs.map((x: any) => (
                <fieldset key={x.id}>
                  {[x.left, x.right].map((w) => (
                    <button
                      key={w.id}
                      onClick={() => {
                        seek(w.startMs);
                        close();
                      }}
                    >
                      {clock(w.startMs)} {w.text}
                    </button>
                  ))}
                  <p>{x.answer ? t("해소됨", "Resolved") : question}</p>
                  {options(
                    x.answer,
                    (answer: string) =>
                      answer && send("resolve", { id: x.id, answer }),
                    t("후속 근거 연결", "Link follow-up"),
                  )}
                </fieldset>
              ))}
            {field("questions", t("확인 질문", "Open questions"))}
            <h3>
              {t("평가표", "Rubric")} · v{d.history.length || 1}
            </h3>
            {review.items.map((r: any, i: number) => {
              const change = (obj: any) =>
                update({
                  items: review.items.map((x: any, j: number) =>
                    i === j ? { ...x, ...obj } : x,
                  ),
                });
              return (
                <fieldset key={i}>
                  <div className="row">
                    <input
                      value={r.name}
                      onChange={(e) => change({ name: e.target.value })}
                    />
                    <button
                      onClick={() =>
                        update({
                          items: review.items.filter(
                            (_: any, j: number) => j !== i,
                          ),
                        })
                      }
                    >
                      <X />
                    </button>
                  </div>
                  <textarea
                    value={r.criteria}
                    onChange={(e) => change({ criteria: e.target.value })}
                  />
                  {options(
                    r.support,
                    (support: string) => change({ support }),
                    t("근거 발화", "Evidence"),
                  )}
                  {options(
                    r.contra,
                    (contra: string) => change({ contra }),
                    t("반대 근거", "Counterevidence"),
                  )}
                  <div className="row">
                    <label>
                      <input
                        type="checkbox"
                        checked={!!r.opportunity}
                        onChange={(e) =>
                          change({ opportunity: e.target.checked, score: null })
                        }
                      />
                      {t("관찰 기회", "Opportunity")}
                    </label>
                    <select
                      disabled={!r.opportunity}
                      value={r.score || ""}
                      onChange={(e) =>
                        change({ score: Number(e.target.value) || null })
                      }
                    >
                      <option value="">{t("미관찰", "Unobserved")}</option>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    placeholder={t("평가자 의견", "Notes")}
                    value={r.note || ""}
                    onChange={(e) => change({ note: e.target.value })}
                  />
                </fieldset>
              );
            })}
            <button
              onClick={() =>
                update({ items: [...review.items, { name: "", criteria: "" }] })
              }
            >
              <Plus />
              {t("항목 추가", "Add criterion")}
            </button>
            {field("strength", t("강점", "Strengths"))}
            {field("next", t("개선 행동", "Next steps"))}
            <input
              placeholder={t("승인자 이름", "Reviewer name")}
              value={review.approver || ""}
              onChange={(e) => update({ approver: e.target.value })}
            />
            <div className="row">
              <button onClick={() => save()}>
                {t("초안 저장", "Save draft")}
              </button>
              <button
                className="primary"
                disabled={analyzing || !review.approver?.trim()}
                onClick={() => save(true)}
              >
                <Check />
                {t("평가 승인", "Approve")}
              </button>
            </div>
            {report && (
              <>
                <h3>{t("승인본", "Approved")}</h3>
                <select
                  value={report.version - 1}
                  onChange={(e) => setVersion(+e.target.value)}
                >
                  {d.reports.map((r: any, i: number) => (
                    <option key={i} value={i}>
                      v{r.version} · {r.review.approver}
                    </option>
                  ))}
                </select>
                <button onClick={() => window.print()}>
                  <FileDown /> PDF
                </button>
                <button onClick={() => download(report, "report")}>JSON</button>
              </>
            )}
            <button
              onClick={async () =>
                download(await api(d.id + "/events"), "timeline")
              }
            >
              {t("분석 이벤트", "Timeline")} JSON
            </button>
          </>
        )}
      </article>
      {report && (
        <div className="print">
          <h1>{report.title}</h1>
          <p>
            {report.sessionId} · {clock(report.duration)} · v{report.version} ·{" "}
            {new Date(report.approvedAt * 1000).toLocaleString()}
          </p>
          <h2>
            {t("평가표", "Rubric")} v{report.rubricVersion} ·{" "}
            {t("승인자", "Reviewer")} {report.review.approver}
          </h2>
          <Feedback data={report.nonverbal} />
          {report.review.items.map((x: any, i: number) => (
            <section key={i}>
              <h3>
                {x.name} / {x.score || t("미관찰", "Unobserved")}
              </h3>
              {x.criteria}
              <p>{x.note}</p>
              {["support", "contra"].map((k) => {
                const w = report.evidence.find((w: any) => w.id === x[k]);
                return (
                  w && (
                    <p key={k}>
                      {k} · {clock(w.startMs)} {w.speakerId} “{w.text}” v
                      {w.revision}
                    </p>
                  )
                );
              })}
            </section>
          ))}
          <p>
            {t("강점", "Strengths")} · {report.review.strength}
          </p>
          <p>
            {t("개선 행동", "Next steps")} · {report.review.next}
          </p>
          <p>
            {t("확인 질문", "Questions")} · {report.review.questions}
          </p>
          {report.questions
            .filter((x: any) => !x.answer)
            .map((x: any) => (
              <p key={x.id}>
                {clock(x.left.startMs)} {x.left.text} / {clock(x.right.startMs)}{" "}
                {x.right.text} · {question}
              </p>
            ))}
          <p>
            {t("품질 한계", "Limitations")} · {report.quality.join(", ")} ·{" "}
            {t(
              "혼합 음성은 화자를 자동 구분하지 않음",
              "Mixed tracks have no automatic speaker attribution",
            )}
          </p>
        </div>
      )}
    </div>
  );
}
