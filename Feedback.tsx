import { Evidence } from "./Evidence";
import { meaning } from "./meaning";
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
    brow: t("눈썹 높이", "Brow height"),
    hand: t("손 검출", "Hand detected"),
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
              {e.context.map((w: any) => (
                <p key={w.id}>
                  {w.speakerId || "—"} “{w.text}”
                </p>
              ))}
              <p>
                <b>POSSIBLE MEANING</b>{" "}
                {meaning(e.kind, e.delta ?? 0, e.context.length > 0)}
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
          "IOD는 눈 사이 거리입니다. 인용은 같은 시점의 대화입니다. 인물과 화자의 일치 여부는 직접 확인하세요. 역량 점수에 반영하지 않습니다.",
          "IOD means interocular distance. Verify speaker attribution. No scoring effect.",
        )}
      </p>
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
