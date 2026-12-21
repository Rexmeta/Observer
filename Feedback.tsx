import { faceNames, FaceSummary } from "./FaceMetrics";
import { Evidence } from "./Evidence";
import { contextual, cueLabel, meaning } from "./meaning";
import React from "react";
import { clock, tr as t } from "./shared";
export function Feedback({ data, seek }: any) {
  if (!data?.sampleCount)
    return data?.evidence?.mentions.length ? (
      <div className="nv">
        <Evidence data={data.evidence} seek={seek} />
      </div>
    ) : null;
  const labels: Record<string, string> = {
    tilt: t("눈 연결선 각도", "Eye line"),
    mouth: t("입술 간격", "Lip opening"),
    ...faceNames,
    brow: t("눈썹 높이", "Brow height"),
    hand: t("손 검출", "Hand detected"),
    partial: t("일부 가림·경계", "Partial"),
    small: t("작은 얼굴", "Small face"),
    side: t("측면", "Side view"),
    motion: t("화면 이동", "Motion"),
    box: t("위치만 검출", "Location only"),
    dark: t("저조도", "Dark"),
    multiple: t("대상 미지정", "Unselected"),
    noFace: t("얼굴 없음", "No face"),
  };
  return (
    <div className="nv">
      <h3>{t("비언어 행동 관찰", "Nonverbal observations")}</h3>
      <p>
        {t("유효 표본", "Usable samples")} {data.usable} / {data.sampleCount} ·{" "}
        {Math.round((data.usable / data.sampleCount) * 100)}%
      </p>
      <p>
        {Object.entries(data.excluded)
          .map(([k, n]) => labels[k] + " " + n)
          .join(" · ")}
      </p>
      <FaceSummary groups={data.facialMetrics} />
      {data.mouthAudio?.length > 0 && (
        <section className="mouthAudio">
          <h3>{t("입 움직임과 혼합 음성", "Mouth motion and mixed audio")}</h3>
          {data.mouthAudio.map((g: any) => (
            <div key={g.track}>
              <b>
                P{g.track} · {t("비교 가능", "Comparable")} {g.pairs}　
                {t("음성 정보 부족", "Audio unavailable")} {g.unknown}
              </b>
              {g.pairs > 0 && (
                <p>
                  {t("입 벌림 변화", "Opening change")} {g.movement}　
                  {t("음성 감지", "Speech")} {g.voice}　{t("동시 관찰", "Both")}{" "}
                  {g.both}
                </p>
              )}
              {g.examples.map((x: any) => (
                <p key={x.time}>
                  {seek ? (
                    <button onClick={() => seek(Math.max(0, x.time - 500))}>
                      ▶ {clock(x.time)}
                    </button>
                  ) : (
                    clock(x.time)
                  )}
                  　Δ {x.delta} % IOD ·{" "}
                  {x.voice
                    ? t("음성 감지", "Speech detected")
                    : t("음성 미검출", "Speech not detected")}
                </p>
              ))}
            </div>
          ))}
          <small>
            {t(
              "같은 인물의 인접 표본에서 입술 간격이 눈 사이 거리의 5% 이상 변한 경우와 혼합 음성 감지를 비교합니다. 수치는 표본 쌍의 개수입니다. 화자나 발언 내용을 확인하려면 원본을 검토하세요.",
              "Counts compare adjacent samples with lip opening changes of at least 5% of eye separation against mixed audio. Review the source to verify the speaker and words.",
            )}
          </small>
        </section>
      )}
      {data.eyeDips?.length > 0 && (
        <section>
          <h3>{t("양쪽 눈 열림 감소·복귀", "Bilateral eye dips")}</h3>
          <p>
            {t(
              "고속 표본에서 찾은 깜빡임 후보입니다. 최근 관찰 기록에 남은 장면만 표시합니다. 원본에서 가림 여부를 확인하세요.",
              "Possible blinks from high-rate sampling. Only retained events are shown. Check for occlusions.",
            )}
          </p>
          {data.eyeDips.map((x: any) => (
            <p key={x.track + "-" + x.time}>
              {seek ? (
                <button onClick={() => seek(Math.max(0, x.time - 500))}>
                  ▶ {clock(x.time)}
                </button>
              ) : (
                clock(x.time)
              )}{" "}
              P{x.track} · {x.duration} ms · {x.base} → {x.value} EAR ×100
            </p>
          ))}
        </section>
      )}
      {data.tracks.map((p: any) => (
        <section key={p.track}>
          <b>
            P{p.track}　{clock(p.startMs)} – {clock(p.endMs)} · {p.count}
          </b>
          <p>
            {p.count < 10
              ? t("표본 부족 · 해석 보류", "Insufficient samples")
              : t("구간 중앙값", "Segment medians") +
                " · " +
                Object.entries(p.baseline)
                  .map(
                    ([k, v]) =>
                      labels[k] + " " + v + (k === "tilt" ? "°" : "% IOD"),
                  )
                  .join(" · ")}
          </p>
          {p.ranges && (
            <div className="movementRanges">
              <p>
                {t(
                  "관찰 범위와 중앙값 대비 변화 표본",
                  "Observed range and changes from median",
                )}
              </p>
              {Object.entries(p.ranges).map(([kind, r]: [string, any]) => {
                const unit = kind === "tilt" ? "°" : "% IOD";
                return (
                  <div key={kind}>
                    <b>{labels[kind]}</b>
                    <span>
                      {r.low} – {r.high}
                      {unit}
                    </span>
                    <span>
                      Δ ≥ {r.threshold}
                      {unit}　{r.changed}/{p.count}
                    </span>
                  </div>
                );
              })}
              <p>
                {t(
                  "변화 표본 수는 기준 이상 차이가 난 측정 횟수입니다. 하나의 동작이 여러 번 측정될 수 있습니다.",
                  "Counts are samples at least the indicated distance from the median. One movement can span several samples.",
                )}
              </p>
            </div>
          )}
          {p.events.map((e: any) => (
            <div key={e.kind}>
              {seek ? (
                <button onClick={() => seek(Math.max(0, e.atMs - 1500))}>
                  ▶ {clock(e.atMs)}
                </button>
              ) : (
                clock(e.atMs)
              )}{" "}
              <strong>
                {labels[e.kind]} {e.value} {e.unit}
              </strong>{" "}
              {e.delta != null &&
                " (Δ " + (e.delta > 0 ? "+" : "") + e.delta + ")"}
              {e.speech && (
                <div className="speechCue">
                  <b>
                    {cueLabel(e.speech) ||
                      (e.speech.status === "missing"
                        ? t("동시 발화 없음", "No concurrent transcript")
                        : t("동시 발화", "Concurrent transcript"))}
                  </b>
                  {e.speech.afterQuestion && (
                    <p>
                      {t("직전 질문", "Prior question")} · “
                      {e.speech.afterQuestion.text}” (+
                      {e.speech.afterQuestion.gapMs} ms)
                    </p>
                  )}
                  {e.speech.doi && (
                    <a
                      href={"https://doi.org/" + e.speech.doi}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {" "}
                      ↗ {e.speech.doi}
                    </a>
                  )}
                </div>
              )}
              {e.context.map((w: any) => (
                <p key={w.id}>
                  {e.speech &&
                    (w.id === e.speech.id
                      ? t("동시", "At event")
                      : t("인접·중첩", "Nearby/overlap"))}{" "}
                  {w.speakerId || "—"} “{w.text}”
                </p>
              ))}
              <p>
                <b>POSSIBLE MEANING</b>{" "}
                {e.speech
                  ? contextual(e.kind, e.delta ?? 0, e.speech)
                  : meaning(e.kind, e.delta ?? 0, e.context.length > 0)}
              </p>
              <p>
                {e.kind === "hand"
                  ? t(
                      "손동작이 설명의 어느 부분과 함께 나타났는지 영상을 확인하세요.",
                      "Review the gesture alongside the words.",
                    )
                  : t(
                      "앞뒤 발화를 비교하고 자세나 촬영 각도가 달라졌는지 확인하세요.",
                      "Compare nearby speech and check changes in posture or framing.",
                    )}
              </p>
            </div>
          ))}
        </section>
      ))}
      <p>
        {t(
          "IOD는 눈 사이 거리입니다. 인용은 관찰 시각 전후 0.5초와 겹치는 발화입니다. 인물과 화자의 일치 여부는 직접 확인하세요. 역량 점수에 반영하지 않습니다.",
          "IOD means interocular distance. Verify speaker attribution. No scoring effect.",
        )}
      </p>
      {data.speechContext && (
        <section className="speechStudies">
          <h3>{t("발화 맥락 연구와 한계", "Discourse research and limits")}</h3>
          {Object.entries(data.speechContext.studies).map(([key, doi]: any) => (
            <p key={key}>
              <a
                target="_blank"
                rel="noreferrer"
                href={"https://doi.org/" + doi}
              >
                {
                  (
                    {
                      repair: "Hömke et al. (2025)",
                      question: "Nota et al. (2023)",
                      focus: "Gabriel et al. (2025)",
                      gesture: "Chu et al. (2026)",
                    } as any
                  )[key]
                }
              </a>{" "}
              ·{" "}
              {
                (
                  {
                    repair: t(
                      "대화 자료와 아바타 실험에서 눈썹 움직임과 재확인 방식이 관련됐습니다. 이 앱은 찡그림 자체를 분류하지 않습니다.",
                      "Conversational repair varied with brow actions. Height alone cannot identify a furrow.",
                    ),
                    question: t(
                      "아바타의 눈썹 움직임이 질문 인지 시간을 단축했습니다. 개인의 의도를 판정할 수 없습니다.",
                      "Avatar brow movements sped question recognition. Intent is unknown.",
                    ),
                    focus: t(
                      "스페인어 자극 30개 분석에서 앞선 실험의 약 30%는 강조 지점이 제대로 전달되지 않았습니다. 음높이만으로 강조를 정하지 않습니다.",
                      "In a set of 30 Spanish stimuli, listeners missed focus in about 30%. Pitch alone is insufficient.",
                    ),
                    gesture: t(
                      "4개 실험에서 손짓과 발화 중 한쪽을 방해하면 다른 쪽의 수행 시간도 늘었습니다. 손 검출만으로 동작의 뜻을 알 수 없습니다.",
                      "Across four experiments, disrupting gesture or speech prolonged the other. Hand visibility cannot establish meaning.",
                    ),
                  } as any
                )[key]
              }
            </p>
          ))}
          <small>
            {t(
              "연구 통계는 이 앱의 정확도나 개인별 확률이 아닙니다.",
              "Study statistics do not estimate individual probabilities or app accuracy.",
            )}
          </small>
        </section>
      )}
      <Evidence data={data.evidence} seek={seek} />
      {data.sources.map((s: string) => (
        <div key={s}>
          <a href={"https://doi.org/" + s} target="_blank" rel="noreferrer">
            {s}
          </a>
        </div>
      ))}
    </div>
  );
}
