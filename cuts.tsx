import { faceNames, FaceReadout } from "./FaceMetrics";
import { CutEvidence } from "./Evidence";
import { contextual, speechAt, cueLabel } from "./meaning";
import React, { useRef, useState, useEffect } from "react";
import { tr as t, clock } from "./shared";
import { X, ChevronLeft, ChevronRight, Play } from "lucide-react";

export function measure(f: any, time: number) {
  const [a, b, , , u, v] = f.pts,
    dx = b[0] - a[0],
    dy = (b[1] - a[1]) * f.ratio;
  const height = (p: number[]) =>
    (100 * ((p[1] - a[1]) * f.ratio * dx - (p[0] - a[0]) * dy)) /
    (dx * dx + dy * dy);
  return {
    t: time,
    tilt: (Math.atan2(dy, dx) * 180) / Math.PI,
    mouth: Math.abs(height(u) - height(v)),
    brow: -(height(f.brows[0][2]) + height(f.brows[1][2])) / 2,
  };
}
const titles: Record<string, string> = {
  eyeGap: faceNames.eyeGap,
  browGap: faceNames.browGap,
  lipGap: faceNames.lipGap,
  mouth: t("입술 벌어짐", "Lip opening"),
  brow: t("눈썹 높이", "Brow height"),
  tilt: t("눈 연결선 기울기", "Eye line tilt"),
  pitch: t("음높이 상승", "Pitch rise"),
  repeat: t("표현 반복", "Repeated phrase"),
};
export function CutView({
  cuts,
  open,
  view,
  session,
  video,
  rows,
  restore,
}: any) {
  const index = cuts.findIndex((x: any) => x.id === open),
    cut = cuts[index];
  const [mode, choose] = useState(cut?.kind),
    [timer, count] = useState(0);
  const img = useRef<HTMLCanvasElement>(null),
    wide = useRef<HTMLVideoElement>(null);
  const [scale, rescale] = useState(1),
    [ready, loaded] = useState(false);
  function resume() {
    restore(cut);
    view("");
    video.current.currentTime = cut.time / 1000;
    video.current.play();
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") view("");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!timer) return;
    const id = setTimeout(
      () => (timer === 1 ? resume() : count(timer - 1)),
      100,
    );
    return () => clearTimeout(id);
  }, [timer]);
  useEffect(() => {
    if (!cut) return;
    const v = wide.current!,
      canvas = img.current!,
      c = canvas.getContext("2d")!;
    loaded(false);
    function render() {
      if (v.seeking || v.readyState < 2) return;
      const f = cut.face,
        [l, r, a, b, u, d] = f.pts,
        W = v.videoWidth,
        H = v.videoHeight;
      const points =
        mode === "eyeGap"
          ? f.eyes.flat()
          : mode === "tilt"
            ? [l, r]
            : mode === "brow" || mode === "browGap"
              ? f.brows.flat()
              : f.lips;
      const xs = points.map((p: number[]) => p[0] * W),
        ys = points.map((p: number[]) => p[1] * H);
      const width = Math.min(
        W,
        (H * 16) / 9,
        Math.max(
          (Math.max(...xs) - Math.min(...xs)) * (mode === "mouth" ? 2.2 : 1.75),
          (Math.max(...ys) - Math.min(...ys)) * 2.8,
          1,
        ),
      );
      const height = (width * 9) / 16;
      const x = Math.min(
          W - width,
          Math.max(0, (Math.min(...xs) + Math.max(...xs) - width) / 2),
        ),
        y = Math.min(
          H - height,
          Math.max(0, (Math.min(...ys) + Math.max(...ys) - height) / 2),
        );
      rescale(W / width);
      c.drawImage(v, x, y, width, height, 0, 0, 1280, 720);
      const map = ([a, b]: number[]) => [
        ((a * W - x) * 1280) / width,
        ((b * H - y) * 720) / height,
      ];
      const draw = (pts: any[], col: string) => {
        c.lineWidth = 3;
        c.strokeStyle = col;
        c.beginPath();
        for (const p of pts) {
          const [x, y] = map(p);
          c.lineTo(x, y);
        }
        c.stroke();
        for (const p of pts) {
          const [x, y] = map(p);
          c.fillStyle = col;
          c.beginPath();
          c.arc(x, y, 6, 0, 7);
          c.fill();
          c.strokeStyle = "#081518";
          c.lineWidth = 1;
          c.stroke();
        }
      };
      const tag = (p: number[], text: string, col: string) => {
        const [px, py] = map(p),
          dir = px > 640 ? 1 : -1,
          tx = Math.max(90, Math.min(1190, px + dir * 160)),
          ty = Math.max(105, Math.min(610, py + (py > 360 ? 64 : -64)));
        c.strokeStyle = col;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(px, py);
        c.lineTo(tx - dir * 92, ty);
        c.lineTo(tx, ty);
        c.stroke();
        c.fillStyle = "#081518";
        c.fillRect(tx - 79, ty - 19, 158, 38);
        c.fillStyle = col;
        c.font = "bold 21px monospace";
        c.textAlign = "center";
        c.fillText(text, tx, ty + 7);
      };
      if (mode === "tilt") {
        const [xx, yy] = map(l);
        c.strokeStyle = "white";
        c.setLineDash([9, 9]);
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(xx, yy);
        c.lineTo(map(r)[0], yy);
        c.stroke();
        c.setLineDash([]);
        draw([l, r], "#74dad3");
        tag(r, measure(f, cut.time).tilt.toFixed(1) + "°", "#74dad3");
      } else if (mode === "eyeGap") {
        f.eyes.forEach((points: number[][], j: number) => {
          const color = j ? "#74dad3" : "#ceff78";
          draw([...points, points[0]], color);
          tag(points[j ? 3 : 0], j ? "R" : "L", color);
        });
      } else if (mode === "brow" || mode === "browGap") {
        for (const row of f.brows) draw(row, "#ceff78");
        tag(f.brows[0][2], "BROW", "#ceff78");
      } else {
        draw([...f.lips, f.lips[0]], "#ceff78");
        tag(b, "CORNER", "#f4b493");
        tag(f.lips[15], "LOWER LIP", "#ceff78");
      }
      loaded(true);
    }
    function seek() {
      if (Math.abs(v.currentTime - cut.time / 1000) < 0.0005) render();
      else v.currentTime = cut.time / 1000;
    }
    v.onloadeddata = seek;
    v.onseeked = render;
    if (v.readyState >= 2) seek();
    return () => {
      v.onloadeddata = null;
      v.onseeked = null;
    };
  }, [cut, mode]);
  if (!cut) return null;
  const audio = mode === "pitch" || mode === "repeat",
    sample = Math.floor(cut.time / 20);
  const series: number[][] = audio
    ? rows
        .slice(Math.max(0, sample - 70), sample + 71)
        .map((r: any, i: number) => [
          (Math.max(0, sample - 70) + i) * 20,
          r[mode === "pitch" ? 1 : 0],
        ])
        .filter((r: any) => r[1] != null)
    : cut.history
        .filter((p: any) => Number.isFinite(p[mode]))
        .map((p: any) => [p.t, p[mode]]);
  const unit = audio
    ? mode === "pitch"
      ? " Hz"
      : " dBFS"
    : mode === "tilt"
      ? "°"
      : mode === "eyeGap"
        ? " EAR ×100"
        : "% IOD";
  const values = series.map((p) => p[1]),
    lo = Math.min(0, ...values),
    hi = Math.max(0, ...values),
    span = Math.max(hi - lo, 1);
  const value = audio
    ? rows[sample]?.[mode === "pitch" ? 1 : 0]
    : cut.history.at(-1)?.[mode];
  const start = Math.max(0, cut.time - 1400),
    end = Math.max(start + 1000, cut.time + (audio ? 1400 : 100));
  const Xpos = (v: number) => (1000 * (v - start)) / (end - start),
    Y = (v: number) => 110 - (96 * (v - lo)) / span;
  const speech = speechAt(session, cut.time);
  const quote =
    !speech?.overlap &&
    session.words.find(
      (w: any) => !w.withdrawn && w.startMs <= cut.time && w.endMs > cut.time,
    );
  const before = series.filter(
    ([time]) => time >= cut.time - 600 && time < cut.time - 120,
  );
  const base =
    before.length >= 3
      ? before.map((p) => p[1]).sort((a, b) => a - b)[
          Math.floor(before.length / 2)
        ]
      : NaN;
  const delta = value == null ? NaN : value - base;
  const revised = mode === "repeat" && quote?.revision !== cut.word;
  const observed =
    mode === "repeat"
      ? revised
        ? t("원문이 수정됐습니다.", "Transcript revised.")
        : t(
            "한 발화 안에서 같은 표현이 이어집니다.",
            "A phrase repeats in one utterance.",
          )
      : Number.isFinite(delta)
        ? t("직전 0.6초 구간의 중앙값 ", "Prior 0.6 s median ") +
          base.toFixed(1) +
          unit +
          " → " +
          value.toFixed(1) +
          unit
        : t(
            "이 시점의 측정값만 표시합니다.",
            "Only the current measurement is available.",
          );
  const nav = (i: number) => {
    view(cuts[i].id);
    choose(cuts[i].kind);
    count(0);
  };
  const color = mode === "tilt" || mode === "pitch" ? "#74dad3" : "#ceff78";
  return (
    <div className="cutView" role="dialog" aria-label="Close-up">
      <header>
        <strong>{document.title}</strong>
        <span className="title">{session.title}</span>
        <div className="grow" />
        <b>
          CLOSE-UP　{String(index + 1).padStart(2, "0")} /{" "}
          {String(cuts.length).padStart(2, "0")}
        </b>
        <button aria-label="Close" onClick={() => view("")}>
          <X />
        </button>
      </header>
      <div className="cutGrid">
        <div className="cutLeft">
          <div className="freeze">
            <canvas
              ref={img}
              width="1280"
              height="720"
              style={{ opacity: ready ? 1 : 0 }}
            />
            <b>FREEZE FRAME</b>
            <b>{scale.toFixed(1)}× CROP</b>
            <div>
              P{cut.person}　{titles[mode]} <span>{clock(cut.time)}</span>
            </div>
          </div>
          <div className="curve">
            <label style={{ color }}>
              {audio
                ? mode === "pitch"
                  ? "VOICE PITCH"
                  : "AUDIO LEVEL"
                : mode.endsWith("Gap")
                  ? "LEFT − RIGHT"
                  : mode === "tilt"
                    ? "EYE LINE"
                    : mode === "mouth"
                      ? "LIP OPENING"
                      : "BROW HEIGHT"}
              　{unit}
            </label>
            {series.length < 2 && (
              <small> · {t("연속 표본 부족", "Insufficient samples")}</small>
            )}
            <svg viewBox="0 0 1000 125" preserveAspectRatio="none">
              {series
                .slice(1)
                .map(
                  ([time, v], i) =>
                    time - series[i][0] < 300 && (
                      <line
                        key={i}
                        x1={Xpos(series[i][0])}
                        y1={Y(series[i][1])}
                        x2={Xpos(time)}
                        y2={Y(v)}
                        stroke={time <= cut.time ? color : "#617e83"}
                        strokeWidth="3"
                      />
                    ),
                )}
              <line
                x1={Xpos(cut.time)}
                x2={Xpos(cut.time)}
                y2="125"
                stroke="white"
              />
              {value != null && (
                <circle cx={Xpos(cut.time)} cy={Y(value)} r="6" fill="white" />
              )}
            </svg>
            <div className="row">
              <small>{clock(start)}</small>
              <small>{clock(end)}</small>
            </div>
          </div>
        </div>
        <aside>
          <div className="segments">
            {cuts.map((x: any, i: number) => (
              <button
                key={x.id}
                aria-label={"Cut " + (i + 1)}
                onClick={() => nav(i)}
                aria-pressed={i === index}
              />
            ))}
          </div>
          <label>OBSERVATION · P{cut.person}</label>
          <h1>
            {mode === "repeat" && quote?.revision !== cut.word
              ? t("전사 변경 · 재확인", "Transcript revised")
              : titles[mode]}
          </h1>
          {quote && <h2>“{quote.text}”</h2>}
          <p className="observed">{observed}</p>
          <div className="detail">
            <label>POSSIBLE MEANING</label>
            <p>
              {cueLabel(speech) && <b>{cueLabel(speech)} · </b>}
              {contextual(
                mode,
                revised ? NaN : mode === "repeat" ? 0 : delta,
                speech,
              )}
            </p>
          </div>
          {cut.detail && (
            <FaceReadout
              detail={cut.detail}
              track={cut.person}
              limited={false}
            />
          )}
          <CutEvidence sid={session.id} time={cut.time} />
          <div className="metric" style={{ color }}>
            {value == null ? "—" : value.toFixed(1) + unit}
          </div>
          <small>
            {audio
              ? t("혼합 음성 · 화자 확인 필요", "Mixed audio · verify speaker")
              : mode.endsWith("Gap")
                ? t("원본 왼쪽 값 − 오른쪽 값", "Source left minus right")
                : mode === "tilt"
                  ? t("눈 연결선과 수평선 사이 각도", "Eye line vs. horizontal")
                  : t(
                      "눈 사이 거리를 100으로 환산한 값",
                      "Relative to eye separation",
                    )}
          </small>
          <div className="wide">
            <video
              ref={wide}
              muted
              playsInline
              preload="auto"
              src={"/ui/" + session.id + "/play"}
            />
            <label>WIDER VIEW</label>
          </div>
          <div className="modes">
            {Object.keys(titles)
              .filter(
                (k) =>
                  k === cut.kind ||
                  ["mouth", "tilt", "brow"].includes(k) ||
                  (k.endsWith("Gap") &&
                    Number.isFinite(cut.history.at(-1)?.[k])),
              )
              .map((k) => (
                <button
                  aria-pressed={mode === k}
                  key={k}
                  onClick={() => choose(k)}
                >
                  {titles[k]}
                </button>
              ))}
          </div>
          <p>
            {t(
              "관찰값으로 거짓말 여부를 판단할 수 없습니다.",
              "These measurements cannot establish deception.",
            )}
          </p>
          <div className="row">
            <button
              disabled={!index}
              aria-label="Previous"
              onClick={() => nav(index - 1)}
            >
              <ChevronLeft />
            </button>
            <button className="primary" onClick={resume}>
              <Play />
              {t("이 장면부터 재생", "Resume")}
            </button>
            <button onClick={() => count(timer ? 0 : 30)}>
              {timer ? (timer / 10).toFixed(1) + "s ×" : t("3초 후", "In 3s")}
            </button>
            <button
              disabled={index === cuts.length - 1}
              aria-label="Next"
              onClick={() => nav(index + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
