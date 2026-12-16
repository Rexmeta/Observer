import React, { useEffect, useState } from "react";
import { api, clock, tr as t } from "./shared";

const names: Record<string, string> = {
  emotion: t("감정 표현", "Emotion language"),
  verification: t("진실성 · 자료 대조", "Claim verification"),
  attention: t("집중 관련 표현", "Attention language"),
  clarify: t("재확인 요청", "Clarification"),
  tilt: t("눈 연결선 각도", "Eye line"),
  mouth: t("입술 간격", "Lip opening"),
  brow: t("눈썹 높이", "Brow height"),
};
const guide: Record<string, string> = {
  emotion: t(
    "감정을 직접 설명하는 대목일 수 있습니다. 현재 경험인지, 과거 회상이나 인용인지 확인하세요.",
    "Check whether this describes a present feeling, a memory or a quotation.",
  ),
  verification: t(
    "원자료로 발언을 확인할 수 있습니다. 자료의 작성일과 해당 문구를 대조하세요. 언급만으로 사실 여부는 알 수 없습니다.",
    "Check the original document, date and wording. Mentioning it does not establish truth.",
  ),
  attention: t(
    "집중이나 청취 상태를 설명한 대목일 수 있습니다. 본인의 설명과 당시 음향 상태를 확인하세요.",
    "Check the speaker’s description and audio conditions.",
  ),
  clarify: t(
    "이해를 확인하거나 잘 들리지 않아 되물었을 수 있습니다. 이후 답변에서 질문의 조건을 반영했는지 살펴보세요.",
    "This may be a comprehension or audio check. Review whether the answer addresses the question.",
  ),
};
const limits = t(
  "표정만으로 감정을, 말투로 진실성을, 고개 방향으로 집중도를 판정할 수 없습니다.",
  "Facial movement, tone and head angle cannot establish emotion, truthfulness or attention.",
);
function Mention({ m, seek }: any) {
  return (
    <div className="mention">
      <strong>{m.tags.map((tag: string) => names[tag]).join(" · ")}</strong>
      <p>
        {seek ? (
          <button onClick={() => seek(Math.max(0, m.startMs - 1000))}>
            ▶ {clock(m.startMs)}
          </button>
        ) : (
          clock(m.startMs)
        )}{" "}
        · {m.speakerId || t("화자 미확인", "Unknown speaker")} “{m.text}”
      </p>
      {m.overlap ? (
        <small>
          {t("겹친 발화 · 비교 제외", "Overlapping speech · excluded")}
        </small>
      ) : m.changes?.length > 0 ? (
        <small>
          {t("발화 첫 1초에 함께 관찰", "First second")} · P{m.track} ·{" "}
          {m.changes.map((k: string) => names[k]).join(", ")}
        </small>
      ) : null}
      {m.tags.map((tag: string) => (
        <p key={tag}>{guide[tag]}</p>
      ))}
    </div>
  );
}
function Sources({ sources }: any) {
  const notes: Record<string, string> = {
    emotion: t(
      "같은 얼굴도 맥락에 따라 평가가 달라졌습니다.",
      "Context affected ratings of the same face.",
    ),
    verification: t(
      "검증 가능한 세부정보의 집단 차이 d = 0.49 (95% CI 0.25–0.74, k = 28). 개인의 진실 확률로 환산할 수 없습니다.",
      "Verifiable detail group difference d = 0.49 (95% CI 0.25–0.74, k = 28). No individual probability.",
    ),
    attention: t(
      "읽기 연구 16개 데이터셋의 안구 운동 결과를 면접 중 고개 각도에 적용할 수 없습니다.",
      "Eye movements across 16 reading datasets do not validate head angle in interviews.",
    ),
  };
  return (
    <div className="research">
      {Object.keys(notes).map((k) => (
        <p key={k}>
          <b>{names[k]}</b> · {notes[k]}{" "}
          {sources[k].map((doi: string, i: number) => (
            <a
              href={"https://doi.org/" + doi}
              target="_blank"
              rel="noreferrer"
              key={doi}
            >
              [{i + 1}]{" "}
            </a>
          ))}
        </p>
      ))}
    </div>
  );
}
export function CutEvidence({ sid, time }: any) {
  const [state, set] = useState<any>();
  useEffect(() => {
    let active = true;
    api(sid + "/observations")
      .then((d) => {
        if (active) set(d.evidence);
      })
      .catch(() => {
        if (active) set(false);
      });
    return () => {
      active = false;
    };
  }, [sid]);
  const hits =
    state?.mentions?.filter((m: any) => m.startMs <= time && time < m.endMs) ??
    [];
  return (
    <div className="cutEvidence">
      <b>{t("발화 근거 확인", "Speech evidence")}</b>
      {hits.map((m: any) => (
        <Mention key={m.id} m={m} />
      ))}
      {state !== false && !hits.length && (
        <p>
          {!state
            ? t("분석 자료 확인 중", "Checking evidence")
            : t(
                "이 시점에 감정·집중 표현이나 대조할 자료의 언급을 찾지 못했습니다.",
                "No matching language or source reference at this time.",
              )}
        </p>
      )}
      {state === false && (
        <p>{t("자료를 불러오지 못했습니다.", "Could not load evidence.")}</p>
      )}
      {state && (
        <details>
          <summary>{t("연구 근거와 한계", "Research and limits")}</summary>
          <Sources sources={state.sources} />
        </details>
      )}
    </div>
  );
}
export function Evidence({ data, seek }: any) {
  if (!data) return null;
  return (
    <section className="evidence">
      <h3>{t("발화와 행동의 연관성", "Speech and behavior")}</h3>
      <p>{limits}</p>
      {data.mentions.length === 0 && (
        <p>
          {t(
            "해당 표현을 찾지 못했습니다. 전사와 화자 표시를 확인하세요.",
            "No matching wording. Check transcript and speaker labels.",
          )}
        </p>
      )}
      {data.mentions.map((m: any) => (
        <Mention key={m.id} m={m} seek={seek} />
      ))}
      <h4>{t("같은 세션 내 비교", "Within-session comparison")}</h4>
      {data.comparisons.length === 0 ? (
        <p>
          {t(
            "상관계수 표시 보류 · 같은 추적 번호와 화자에 대해 해당 표현이 있는 발화와 비교 발화가 각각 5건 이상이고 행동 변화 여부가 달라야 합니다.",
            "Correlation withheld. Each group needs five eligible utterances per track and speaker, with variation in behavior.",
          )}
        </p>
      ) : (
        <>
          <p>
            {t(
              "첫 1초의 변화 건수 / 비교 가능한 발화 수. φ는 두 항목이 함께 나타난 정도입니다. 화면 속 인물과 화자가 같은지 확인하세요. 표본이 작거나 반복 발화가 있으면 값이 크게 달라질 수 있습니다.",
              "Changes in the first second / eligible utterances. Phi measures co-occurrence. Verify the speaker and track. Small or repeated samples may distort results.",
            )}
          </p>
          {data.comparisons.map((c: any, i: number) => (
            <div className="mention" key={i}>
              <b>
                P{c.track} · {c.speakerId} · {names[c.tag]} × {names[c.metric]}
              </b>
              <p>
                {t("표현 있음", "With cue")} {c.withCue.join("/")}　
                {t("비교군", "Controls")} {c.withoutCue.join("/")}　
                <strong>φ {c.phi.toFixed(2)}</strong>
              </p>
              <p>
                {c.leaveOneOut
                  ? t("발화 1건씩 제외한 범위", "Leave-one-out range") +
                    " " +
                    c.leaveOneOut.map((v: number) => v.toFixed(2)).join(" ~ ")
                  : t(
                      "한 건을 제외하면 계산할 수 없는 경우가 있습니다.",
                      "Removing one turn can make this undefined.",
                    )}
                {c.leaveOneOut &&
                  c.leaveOneOut[0] <= 0 &&
                  c.leaveOneOut[1] >= 0 &&
                  t(" · 방향 불확실", " · Direction uncertain")}
              </p>
            </div>
          ))}
        </>
      )}
      <Sources sources={data.sources} />
    </section>
  );
}
