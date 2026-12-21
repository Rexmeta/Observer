import { faceNames } from "./FaceMetrics";
import React, { useState, useEffect, useRef } from "react";
import { api, clock, tr as t, download } from "./shared";
import { cueLabel } from "./meaning";
import { Feedback } from "./Feedback";
import { scan } from "./scan";
import { X, FileChartColumn } from "lucide-react";

const reasons: Record<string, string> = {
  missing: t("미분석", "Not sampled"),
  side: t("측면", "Profile"),
  motion: t("화면 이동", "Motion"),
  box: t("위치만 검출", "Position only"),
  partial: t("일부 가림·경계", "Partial"),
  small: t("작은 얼굴", "Small face"),
  dark: t("저조도", "Dark"),
  multiple: t("여러 얼굴", "Multiple faces"),
  noFace: t("얼굴 미검출", "No face"),
};
function Findings({ data, seek }: any) {
  const highlights = data.tracks
    .flatMap((track: any) =>
      track.events.map((event: any) => ({ ...event, track: track.track })),
    )
    .sort((a: any, b: any) => a.atMs - b.atMs);
  const names: Record<string, string> = {
    tilt: t("눈 연결선 기울기", "Eye line"),
    mouth: t("입술 간격", "Lip opening"),
    ...faceNames,
    brow: t("눈썹 높이", "Brow height"),
    hand: t("손 검출", "Hand detected"),
  };
  if (!highlights.length) return null;
  const counts = data.speechContext?.counts;
  return (
    <section className="findings">
      <h3>{t("대표 장면", "Key moments")}</h3>
      {counts && (
        <div className="speechCue">
          <b>{t("발화 맥락", "Speech context")}</b>　{t("단일 발화", "Single")}{" "}
          {counts.aligned || 0} / {highlights.length}　
          {t("중첩", "Overlapping")} {counts.overlap || 0}　
          {t("전사 공백", "Unmatched")} {counts.missing || 0}
          <br />
          {t(
            "관찰 시각과 전사 구간을 대조했습니다. 화면 인물과 화자의 일치 여부는 직접 확인하세요.",
            "Matches use transcript timing. Verify the person speaking.",
          )}
        </div>
      )}
      {highlights.slice(0, 5).map((e: any) => (
        <p key={e.track + e.kind}>
          {seek ? (
            <button
              className="gapSeek"
              onClick={() => seek(Math.max(0, e.atMs - 1000))}
            >
              ▶ {clock(e.atMs)}
            </button>
          ) : (
            clock(e.atMs)
          )}
          {"　"}P{e.track} · {names[e.kind]}{" "}
          {e.kind === "hand"
            ? e.value + t("개 표본 중 첫 검출", " samples, first detection")
            : t("중앙값 대비 ", "vs. median ") +
              (e.delta > 0 ? "+" : "") +
              e.delta +
              (e.unit === "deg" ? "°" : " " + e.unit)}
          {cueLabel(e.speech) && <b> · {cueLabel(e.speech)}</b>}{" "}
          {(!e.speech || e.speech.status === "aligned") &&
            e.context.length > 0 && <span>　“{e.context[0].text}”</span>}
        </p>
      ))}
      {highlights.length > 5 && (
        <small>
          {t(
            "처음 5개 장면입니다. 나머지는 아래 추적 구간별 결과에서 확인하세요.",
            "First five shown. See each track below for the rest.",
          )}
        </small>
      )}
    </section>
  );
}
export function ResultReport({ d, save, close, seek, rows, neural }: any) {
  const [report, set] = useState(d.lastResult),
    [busy, run] = useState(false),
    [pct, progress] = useState(0),
    [error, warn] = useState("");
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  async function generate(mode: string) {
    const controller = new AbortController();
    abort.current = controller;
    run(true);
    progress(0);
    warn("");
    try {
      const data =
        mode === "full"
          ? await scan(d, controller.signal, progress, rows, neural)
          : {};
      controller.signal.throwIfAborted();
      const result = await api(d.id + "/result", { mode, ...data });
      set(result);
      save(result);
    } catch (e) {
      if (!controller.signal.aborted)
        warn(
          String(e).includes("no_samples")
            ? t(
                "저장된 관찰이 없습니다. 전체 영상을 분석하거나 관찰 대상을 선택해 재생하세요.",
                "No samples. Scan the video or select a face and play.",
              )
            : t(
                "리포트를 만들지 못했습니다. 영상과 모델 설치 상태를 확인한 뒤 다시 시도하세요.",
                "Report failed. Check video and local models before retrying.",
              ),
        );
    } finally {
      run(false);
    }
  }
  const nv = report?.nonverbal;
  const gaps = report?.intervals
    .filter((x: any) => x.quality !== "usable")
    .sort((a: any, b: any) => b.endMs - b.startMs - (a.endMs - a.startMs))
    .slice(0, 5);
  const events = nv?.tracks.reduce(
    (sum: number, x: any) => sum + x.events.length,
    0,
  );
  return (
    <div className="shade finalShade">
      <article
        className="resultSheet"
        role="dialog"
        aria-label={t("비언어 행동 최종 리포트", "Nonverbal report")}
      >
        <div className="resultTools">
          <div className="row">
            <h3>
              <FileChartColumn />
              {t("결과 리포트", "Results")}
            </h3>
            <button
              aria-label="Close report"
              onClick={() => {
                abort.current?.abort();
                close();
              }}
            >
              <X />
            </button>
          </div>
          {busy ? (
            <>
              <p>
                {t(
                  "비언어 행동 분석 중 · 창을 열어 두세요",
                  "Analyzing · keep this window open",
                )}{" "}
                {pct}%
              </p>
              <progress value={pct} max="100" />
              <button
                disabled={pct === 100}
                onClick={() => abort.current?.abort()}
              >
                {t("취소", "Cancel")}
              </button>
            </>
          ) : (
            <>
              <p>
                {d.ready
                  ? t(
                      "전체 분석은 0.2초마다 한 명이 보이는 장면을 측정합니다. 여러 명이 등장하면 원하는 얼굴을 선택해 재생한 뒤 저장된 관찰을 사용하세요.",
                      "Full scan samples a single visible face every 0.2 s. For groups, select a face and play, then use saved observations.",
                    )
                  : t(
                      "저장된 관찰 표본으로 리포트를 생성합니다.",
                      "Report uses saved observations.",
                    )}
              </p>
              {d.ready && neural && (
                <p>
                  {t(
                    "3D 시선 · 전체 분석에서 원본과 반전 영상을 비교하므로 시간이 더 걸립니다.",
                    "3D gaze · full scan also checks mirrored crops and takes longer.",
                  )}
                </p>
              )}
              <div className="resultActions">
                {d.ready && (
                  <button className="primary" onClick={() => generate("full")}>
                    {t(
                      "전체 영상 분석 및 생성",
                      "Scan full video and generate",
                    )}
                  </button>
                )}
                <button onClick={() => generate("saved")}>
                  {t("저장된 관찰로 생성", "Use saved observations")}
                </button>
                {report && (
                  <>
                    <button onClick={() => window.print()}>
                      {t("PDF 저장 · 인쇄", "Save PDF · Print")}
                    </button>
                    <button
                      onClick={() => download(report, "Observer-" + d.id)}
                    >
                      JSON
                    </button>
                  </>
                )}
              </div>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        {report && !busy && (
          <div className="resultBody">
            <label>OBSERVER　 /　 NONVERBAL REPORT</label>
            <h1>{t("비언어 행동 최종 리포트", "Nonverbal behavior report")}</h1>
            <h2>{report.title}</h2>
            <p>
              {new Date(report.generatedAt).toLocaleString()} ·{" "}
              {report.mode === "full"
                ? t("전체 영상 표본", "Full scan")
                : t("저장된 관찰", "Saved observations")}{" "}
              · {clock(report.duration)}
            </p>
            <div className="resultStats">
              {[
                [
                  t("표본 수집률", "Coverage"),
                  (nv.sampleCount === report.expected
                    ? "100"
                    : (
                        Math.floor((1000 * nv.sampleCount) / report.expected) /
                        10
                      ).toString()) + "%",
                ],
                [t("유효 표본", "Usable"), nv.usable + " / " + nv.sampleCount],
                [
                  t("추적 구간", "Tracks"),
                  new Set(
                    [...nv.tracks, ...(nv.facialMetrics || [])].map(
                      (x: any) => x.track,
                    ),
                  ).size,
                ],
                [t("대표 변화·검출", "Highlights"), events],
              ].map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <b>{v}</b>
                </div>
              ))}
            </div>
            <p>
              {!nv.usable &&
              nv.facialMetrics?.some((g: any) => Object.keys(g.limited).length)
                ? t(
                    "제한 측정만 가능합니다. 부위별 표에서 참고값을 확인하세요.",
                    "Only limited measurements available. See the facial measurements table.",
                  )
                : !nv.usable
                  ? t(
                      "측정 가능한 얼굴 표본이 없습니다. 구도와 조명을 확인하세요.",
                      "No usable face samples. Check lighting and framing.",
                    )
                  : !events
                    ? t(
                        "표본이 부족하거나 표시 기준을 충족한 변화가 없습니다.",
                        "Insufficient samples or no qualifying changes.",
                      )
                    : t(
                        "아래의 대표 장면과 전사를 비교해 변화가 나타난 맥락을 확인하세요.",
                        "Review the highlighted moments in context.",
                      )}
            </p>
            <Findings data={nv} seek={d.ready ? seek : undefined} />
            {report.flags?.includes("no audio") && (
              <p>
                {t(
                  "음성 트랙이 없습니다. 영상과 입력된 전사를 기준으로 분석했습니다.",
                  "No audio track. Only video and supplied transcripts are available.",
                )}
              </p>
            )}
            {report.flags?.includes("STT unavailable") && (
              <p>
                {t(
                  "음성 인식이 일부 또는 전체 구간에서 작동하지 않았습니다.",
                  "Speech recognition was partly or wholly unavailable.",
                )}
              </p>
            )}
            {report.gazeRejected != null && (
              <p>
                {t(
                  "3D 시선 · 좌우 반전 비교에서 각도 차이로 제외한 표본",
                  "3D gaze · samples withheld after mirror check",
                )}{" "}
                {report.gazeRejected}
              </p>
            )}
            {report.degraded && (
              <p>
                {t(
                  "보조 얼굴 검출 또는 시선 모델이 일부 구간에서 작동하지 않았습니다.",
                  "Secondary detector or gaze model unavailable for some samples.",
                )}
              </p>
            )}
            <h3>{t("분석 구간", "Coverage timeline")}</h3>
            <svg
              viewBox="0 0 1000 18"
              width="100%"
              preserveAspectRatio="none"
              height="18"
            >
              {report.intervals.map((x: any, i: number) => (
                <rect
                  key={i}
                  x={(1000 * x.startMs) / Math.max(report.duration, 1)}
                  y="0"
                  width={
                    (1000 * (x.endMs - x.startMs)) /
                    Math.max(report.duration, 1)
                  }
                  height="18"
                  fill={
                    x.quality === "usable"
                      ? "#53bdb4"
                      : x.quality === "missing"
                        ? "#68777b"
                        : "#e59768"
                  }
                />
              ))}
            </svg>
            <p>
              {t(
                "청록 · 유효　주황 · 제외　회색 · 미분석",
                "Teal · usable　Orange · excluded　Gray · missing",
              )}
            </p>
            <p>
              {t("전체 표본 구간", "Total time slots")} {report.expected} ·{" "}
              {t("미분석", "Missing")} {report.expected - nv.sampleCount} ·{" "}
              {t("측정 제외", "Excluded")} {nv.sampleCount - nv.usable}
            </p>
            {!!gaps.length && (
              <>
                <small>
                  {t(
                    "가장 긴 제외·미분석 구간 (최대 5개)",
                    "Longest gaps (up to five)",
                  )}
                </small>
                {gaps.map((x: any) => (
                  <p key={x.startMs}>
                    {d.ready ? (
                      <button
                        className="gapSeek"
                        onClick={() => seek(x.startMs)}
                      >
                        ▶ {clock(x.startMs)}
                      </button>
                    ) : (
                      clock(x.startMs)
                    )}{" "}
                    – {clock(x.endMs)}　{reasons[x.quality]}
                  </p>
                ))}
              </>
            )}
            <Feedback data={nv} seek={d.ready ? seek : undefined} />
            <p>
              {t(
                "생성 시점의 자동 분석 결과입니다. 추적 번호는 연속 구간을 나타내며, 인물 식별이나 평가자 승인 여부를 뜻하지 않습니다.",
                "Automated snapshot. Track IDs indicate segments only. Assessor approval is separate.",
              )}
            </p>
          </div>
        )}
      </article>
    </div>
  );
}
