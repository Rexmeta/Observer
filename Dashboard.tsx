import React, { useEffect, useState, useMemo } from "react";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  List,
  Download,
  ArrowLeftRight,
} from "lucide-react";
import { clock, tr as t, download } from "./shared";
import type { Monitor } from "./signals";

export const names: Record<string, string> = {
  brow: t("눈썹 높이", "Brow height"),
  brief: t("짧은 눈썹 변화", "Brief brow motion"),
  mouth: t("입술 간격", "Lip opening"),
  tilt: t("눈 연결선", "Eye line"),
  shoulder: t("어깨 기울기", "Shoulder tilt"),
  pitch: t("음높이", "Pitch"),
  level: t("음량", "Level"),
  pause: t("비발화", "Speech gap"),
  unassigned: t("전사 수치 차이", "Transcript figures"),
  numbers: t("수량·날짜 차이", "Different figures"),
  wording: t("감정 표현 변화", "Changed wording"),
  source: t("자료 언급", "Source reference"),
  emotion: t("감정 표현", "Emotion language"),
};
const units: Record<string, string> = {
  brow: "% IOD",
  brief: "% IOD",
  mouth: "% IOD",
  shoulder: "°",
  tilt: "°",
  pitch: " Hz",
  level: " dBFS",
};
const reasons: Record<string, string> = {
  dark: t("저조도", "Dark"),
  motion: t("화면 이동", "Motion"),
  box: t("위치만", "Box only"),
  noFace: t("얼굴 없음", "No face"),
  multiple: t("대상 선택", "Select face"),
  small: t("작은 얼굴", "Small face"),
  side: t("측면", "Profile"),
};
function explain(x: any) {
  if (x.kind === "unassigned")
    return t(
      "두 발화의 화자와 전사 정확도를 먼저 확인하세요.",
      "Check both speakers and the transcript first.",
    );
  if (x.kind === "numbers")
    return t(
      "기준 날짜·단위와 원자료를 대조하세요.",
      "Check dates, units and the original source.",
    );
  if (x.kind === "wording")
    return t(
      "시점이나 상황이 달라졌는지 두 발언을 확인하세요.",
      "Compare the context and time of both statements.",
    );
  if (x.kind === "source")
    return t(
      "언급된 자료의 원문을 확인하세요.",
      "Verify the referenced document.",
    );
  if (x.kind === "emotion")
    return t(
      "본인 경험인지 인용인지 확인하세요.",
      "Check whether the speaker is quoting someone.",
    );
  if (!x.track)
    return t(
      "혼합 음성 · 화자 전환과 주변 소리를 확인하세요.",
      "Mixed audio · check speaker changes and background noise.",
    );
  if (x.kind === "brief")
    return t(
      "움직임이 돌아왔습니다. 인식 오차일 수도 있습니다.",
      "Motion returned to baseline. Tracking noise is possible.",
    );
  if (x.kind === "mouth")
    return t(
      "발음이나 호흡에 따른 움직임일 수 있습니다.",
      "This may accompany articulation or breathing.",
    );
  return t(
    "자세와 카메라 구도도 확인하세요.",
    "Check posture and camera framing.",
  );
}
function change(x: any) {
  if (x.kind === "pause") return "≥ 1.0 s";
  if (x.right) return "";
  return (
    x.base +
    " → " +
    x.value +
    units[x.kind] +
    (x.duration ? " · " + x.duration + " ms" : "")
  );
}
export function Dashboard({
  focus,
  clearFocus,
  monitor,
  d,
  rows,
  index,
  at,
  live,
  visible,
  body,
  audioEnd,
  seek,
}: {
  focus: any;
  clearFocus: () => void;
  monitor: Monitor;
  d: any;
  rows: any[];
  index: number;
  at: number;
  live: any;
  visible: boolean;
  body: boolean;
  audioEnd: number;
  seek: (time: number, play?: boolean) => void;
}) {
  const [small, fold] = useState(
    () =>
      localStorage.hud === "compact" ||
      (!localStorage.hud && window.innerWidth < 700),
  );
  const [dockLeft, dock] = useState(() => localStorage.hudSide === "left");
  const [history, expand] = useState(false);
  useEffect(() => {
    if (focus) {
      fold(false);
      expand(true);
    }
  }, [focus]);
  const [, refresh] = useState(0);
  const end = live
    ? rows.length
    : Math.floor(Math.min(rows.length, Math.max(0, index)) / 10) * 10;
  useEffect(() => {
    if (end >= 10) {
      const original = monitor.log;
      monitor.audio(rows, end, live ? audioEnd - end * 20 : 0);
      if (original !== monitor.log) refresh((i) => i + 1);
    }
  }, [monitor, end, rows, audioEnd, live]);
  const words = useMemo(
    () =>
      new Map<string, any>(
        d.words.filter((w: any) => !w.withdrawn).map((w: any) => [w.id, w]),
      ),
    [d.words],
  );
  const all = useMemo(
    () =>
      [...monitor.log, ...(d.dialogue || [])].sort((a, b) => b.time - a.time),
    [monitor.log, d.dialogue],
  );
  const events = all.filter((x) => x.time <= at || d.liveEnded);
  const log = live ? events : all;
  const latest = events.find(
    (x) => x.kind === "numbers" || x.kind === "wording",
  );
  const recent = events.find(
    (x) => !x.track || x.track === monitor.last?.track,
  );
  const current =
    latest && at - latest.time < 6500
      ? latest
      : recent && (d.liveEnded || at - recent.time < (live ? 10000 : 5000))
        ? recent
        : null;
  const p = monitor.last;
  const fresh = visible && p && Math.abs(at - p.time) < 650;
  const face = fresh && p?.quality === "usable" ? p : undefined;
  const audio = live && at - audioEnd > 600 ? null : rows[index];
  const briefReady =
    !!face &&
    monitor.samples.length >= 6 &&
    monitor.samples
      .slice(-5)
      .every((s, i, a) => !i || s.time - a[i - 1].time <= 100);
  const f0 = audio?.[2] && audio?.[1] ? Math.round(audio[1]) + " Hz" : "—";
  const context = events.filter(
    (x) =>
      x.right &&
      Math.abs(x.time - (current?.time || 0)) <= 1200 &&
      x.kind === "emotion",
  );
  const combined =
    !!current &&
    events.some(
      (x) =>
        !x.right &&
        !current.right &&
        Boolean(x.track) !== Boolean(current.track) &&
        Math.abs(x.time - current.time) <= 800,
    );
  const item = (x: any) => {
    const right = words.get(x.right),
      left = words.get(x.left);
    const jump = (ms: number, play = false) => {
      if (d.ready && !live) {
        seek(ms, play);
        if (!history) expand(false);
      }
    };
    return (
      <div
        className="hudEvent"
        key={[x.track, x.kind, x.time, x.left, x.right].join("-")}
      >
        <button disabled={!!live || !d.ready} onClick={() => jump(x.time)}>
          <time>{clock(x.time)}</time>
          <b>
            {x.track ? "P" + x.track + " · " : ""}
            {names[x.kind]}
          </b>
        </button>
        {right ? (
          <div className="hudQuote">
            {[left, right].filter(Boolean).map((w, i) => (
              <div
                key={w.id}
                className="quoteRow"
                data-active={at >= w.startMs && at < w.endMs}
              >
                <button
                  disabled={!!live || !d.ready}
                  onClick={() => jump(w.startMs)}
                >
                  <time>
                    {left ? (i ? "B · " : "A · ") : ""}
                    {clock(w.startMs)}
                  </time>
                  {w.speakerId || t("화자 미확인", "Unassigned")} “{w.text}”
                </button>
                {history && !live && d.ready && (
                  <button
                    className="contextPlay"
                    aria-label={
                      t("맥락 재생", "Play context") + " " + clock(w.startMs)
                    }
                    title={t("5초 전부터 재생", "Play from 5 seconds earlier")}
                    onClick={() => jump(Math.max(0, w.startMs - 5000), true)}
                  >
                    ▶ −5s
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <strong>{change(x)}</strong>
        )}
        <p>
          {t("확인", "Check")} · {explain(x)}
        </p>
      </div>
    );
  };
  return (
    <section
      className={
        "hud" +
        (dockLeft ? " dockLeft" : "") +
        (small ? " compact" : "") +
        (history ? " history" : "")
      }
      aria-label={t("실시간 관찰", "Live observations")}
    >
      <div className="hudTop">
        <button
          aria-expanded={!small}
          onClick={() => {
            localStorage.hud = small ? "open" : "compact";
            clearFocus();
            fold(!small);
            expand(false);
          }}
        >
          <Activity /> {t("실시간 관찰", "Monitor")}{" "}
          {small ? <ChevronDown /> : <ChevronUp />}
        </button>
        <button
          aria-label={t("관찰창 위치 전환", "Switch monitor side")}
          title={t("관찰창 위치 전환", "Switch monitor side")}
          onClick={() => {
            localStorage.hudSide = dockLeft ? "right" : "left";
            dock(!dockLeft);
          }}
        >
          <ArrowLeftRight />
        </button>
        {!small && (
          <button
            aria-pressed={history}
            aria-label={t("관찰 기록", "Observation log")}
            onClick={() => {
              clearFocus();
              expand(!history);
            }}
          >
            <List /> {log.length}
          </button>
        )}
      </div>
      {!small &&
        (history ? (
          <div className="hudHistory">
            {!focus && (
              <button
                className="hudExport"
                disabled={!log.length}
                onClick={() =>
                  download(
                    {
                      session: d.id,
                      events: log.map((x) => ({
                        ...x,
                        earlier: words.get(x.left)?.text,
                        quote: words.get(x.right)?.text,
                      })),
                    },
                    "observations-" + d.id,
                  )
                }
              >
                <Download /> JSON
              </button>
            )}
            {!focus && (
              <p>
                {t(
                  "관찰 기록 · 자동 해석은 확인이 필요합니다.",
                  "Observation log · check interpretations.",
                )}
              </p>
            )}
            {focus ? (
              <>
                <button className="allEvents" onClick={clearFocus}>
                  {t("전체 기록 보기", "Show all events")} · {log.length}
                </button>
                {item(focus)}
              </>
            ) : (
              log.map(item)
            )}
          </div>
        ) : (
          <>
            <div className="hudStats">
              <div>
                <span>{face ? "P" + face.track : t("얼굴", "Face")}</span>
                <b>
                  {face
                    ? t("눈썹 ", "Brow ") +
                      face.brow +
                      "%" +
                      " · " +
                      t("입 ", "Lip ") +
                      face.mouth +
                      "%"
                    : !visible
                      ? "OFF"
                      : fresh
                        ? reasons[p!.quality]
                        : "—"}
                </b>
              </div>
              <div>
                <span>{t("눈 / 어깨", "Eyes / shoulders")}</span>
                <b>
                  {face ? face.tilt + "°" : "—"} /{" "}
                  {!body
                    ? "OFF"
                    : face?.shoulder != null
                      ? face.shoulder + "°"
                      : "—"}
                </b>
              </div>
              <div>
                <span>{t("짧은 표정 변화", "Brief motion")}</span>
                <b>
                  {briefReady
                    ? t("관찰 중", "Sampling")
                    : t("표본 부족", "Insufficient")}
                </b>
              </div>
              <div>
                <span>{t("음성", "Audio")}</span>
                <b>
                  {f0} · {audio ? Math.round(audio[0]) + " dBFS" : "—"}
                </b>
              </div>
            </div>
            <div className="hudBar">
              {rows
                .slice(Math.max(0, index - 35), index + 1)
                .map((r: any, i: number) => (
                  <i
                    key={i}
                    style={{
                      height:
                        Math.max(5, Math.min(100, (r[0] + 70) * 1.45)) + "%",
                      background: r[2] ? "var(--mint)" : "#536967",
                    }}
                  />
                ))}
            </div>
            {current ? (
              <>
                {(combined || (!current.right && context.length > 0)) && (
                  <small>
                    {combined
                      ? t(
                          "얼굴·자세와 음성 변화가 인접",
                          "Movement and voice near in time",
                        )
                      : t("감정 표현 발화 인접", "Near emotion wording")}
                  </small>
                )}
                {item(current)}
              </>
            ) : (
              <p>
                {t(
                  "변화 관찰 중 · 얼굴 수치는 눈 사이 거리 대비 %",
                  "Observing · facial values in % eye distance",
                )}
              </p>
            )}
          </>
        ))}
      {!small && (
        <footer>
          {t(
            "행동만으로 감정·거짓말을 판정할 수 없습니다.",
            "Behavior cannot establish emotion or deception.",
          )}
        </footer>
      )}
    </section>
  );
}
