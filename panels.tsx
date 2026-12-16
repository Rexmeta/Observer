import React, { useEffect, useRef, useState, useMemo } from "react";
import { tr as t, clock, spans } from "./shared";
import {
  ZoomIn,
  ZoomOut,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  RotateCw,
  Bookmark,
  Repeat,
  Maximize,
  Subtitles,
  Volume2,
  Settings2,
  Square,
} from "lucide-react";
export function Voice({ rows, index, words, at }: any) {
  const [db, hz] = rows[index] || [];
  const speaker = words.find(
    (w: any) => at >= w.startMs && at < w.endMs,
  )?.speakerId;
  const median = useMemo(() => {
    if (!speaker) return;
    const values = words
      .filter(
        (w: any) =>
          w.speakerId === speaker &&
          !words.some(
            (z: any) => w !== z && w.startMs < z.endMs && w.endMs > z.startMs,
          ),
      )
      .flatMap((w: any) =>
        rows
          .slice(Math.ceil(w.startMs / 20), Math.ceil(w.endMs / 20))
          .filter((r: any) => r[2] && r[1])
          .map((r: any) => r[1]),
      )
      .sort((a: number, b: number) => a - b);
    return values.length >= 25 ? values[Math.floor(values.length / 2)] : null;
  }, [speaker, words, rows]);
  const end = hz ? Math.min(1, Math.max(0, (hz - 50) / 450)) : 0;
  return (
    <section className="voice">
      <label>
        VOICE PITCH <small>F0 · Hz</small>
      </label>
      <div className="meters">
        <svg viewBox="0 0 220 136">
          <g transform="translate(110 109)">
            {Array.from({ length: 61 }, (_, i) => (
              <line
                key={i}
                transform={"rotate(" + (-90 + i * 3) + ")"}
                y1="-99"
                y2={i % 5 ? -88 : -82}
                strokeWidth="2.3"
                stroke={hz && i / 60 <= end ? "#ceff78" : "#365256"}
              />
            ))}
            {hz && (
              <path
                transform={"rotate(" + (-90 + end * 180) + ")"}
                d="M-5 -78L5 -78L0 -87Z"
                fill="white"
              />
            )}
          </g>
          <text
            x="110"
            y="91"
            fontSize="43"
            fill="#eff7f6"
            fontWeight="600"
            textAnchor="middle"
          >
            {hz ? Math.round(hz) : "—"}
          </text>
          <text x="110" y="115" fill="#a6babe" textAnchor="middle">
            Hz
          </text>
          <text x="7" y="128" fontSize="12" fill="#a6babe">
            50
          </text>
          <text x="188" y="128" fontSize="12" fill="#a6babe">
            500
          </text>
        </svg>
        <div className="stats">
          <small>{t("화자 중앙값", "Median")}</small>
          <b>
            {median
              ? median + " Hz"
              : speaker
                ? t("수집 중", "Collecting")
                : t("화자 미확인", "Unknown")}
          </b>
          <small>{t("기준 대비", "Change")}</small>
          <b>
            {median && hz
              ? (hz >= median ? "+" : "") + (hz - median).toFixed(1) + " Hz"
              : "—"}
          </b>
          <b>{db ?? "—"} dBFS</b>
        </div>
        <div className="level">
          {Array.from({ length: 24 }, (_, i) => (
            <i
              key={i}
              style={{
                background:
                  db != null && db > -60 + i * 2.5
                    ? i > 21
                      ? "#f4b493"
                      : "#74dad3"
                    : "",
              }}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
export function Timeline({
  lane,
  onLane,
  selected,
  at,
  length,
  video,
  rows,
  offset,
  seek,
  live,
  marks,
  threshold,
  stop,
  caption,
  setCaption,
  canPlay,
  settings,
  bookmark,
  full,
  fps,
  playing,
}: any) {
  const canvas = useRef<HTMLCanvasElement>(null),
    [zoom, Z] = useState(1),
    [rate, R] = useState(1),
    [loop, L] = useState<number[]>([]),
    [volume, V] = useState(1);
  const span = live ? 60000 : Math.max(1, length / zoom),
    start = live ? offset : Math.max(0, Math.min(length - span, at - span / 2));
  const x = (time: number) => (time - start) / span;
  const quiet = useMemo(
    () => spans(rows, (r) => r[0] < threshold),
    [rows, threshold],
  );
  const visible = marks.filter((m: any) => x(m.atMs) >= 0 && x(m.atMs) <= 1);
  const drawn = useRef<{ p: number; m: any }[]>([]);
  useEffect(() => {
    if (loop.length === 2 && at >= loop[1]) seek(loop[0]);
    const el = canvas.current!;
    function draw() {
      const w = el.clientWidth,
        h = el.clientHeight,
        d = devicePixelRatio,
        c = el.getContext("2d")!;
      el.width = w * d;
      el.height = h * d;
      c.scale(d, d);
      const mid = h / 2 + 4;
      c.fillStyle = "#f4b49335";
      for (const [a, b] of quiet)
        c.fillRect(x(offset + a) * w, 20, ((b - a) * w) / span, h - 38);
      if (loop.length) {
        c.fillStyle = "#ceff7822";
        c.fillRect(
          x(loop[0]) * w,
          20,
          (((loop[1] || at) - loop[0]) * w) / span,
          h - 38,
        );
      }
      c.fillStyle = "#365256";
      c.fillRect(0, mid, w, 1);
      const delta = span / w;
      for (let p = 0; p < w; p += 3) {
        const a = Math.floor((start - offset + p * delta) / 5),
          b = Math.ceil((start - offset + (p + 3) * delta) / 5);
        let peak = 0;
        for (let i = a; i < b; i++)
          peak = Math.max(peak, rows[i >> 2]?.[4 + (i % 4)] || 0);
        const height = Math.sqrt(peak) * (h - 43);
        c.fillStyle = p <= x(at) * w ? "#74dad3" : "#547276";
        c.fillRect(p, mid - height / 2, 2, height);
      }
      const step =
        [
          100, 250, 500, 1000, 2000, 5000, 10000, 30000, 60000, 300000, 3600000,
        ].find((s) => s / delta > 68) || 3600000;
      c.font = '11px "IBM Plex Mono",monospace';
      c.fillStyle = "#98b2b5";
      for (
        let t = Math.ceil(start / step) * step;
        t < start + span;
        t += step
      ) {
        c.fillRect(x(t) * w, h - 18, 1, 4);
        c.fillText(
          step >= 1000 ? clock(t).slice(0, -3) : clock(t),
          x(t) * w,
          h - 2,
        );
      }
      drawn.current = [];
      let last = -50;
      for (const m of visible) {
        const p = Math.min(w - 14, Math.max(14, x(m.atMs) * w));
        if (p - last < 31) continue;
        last = p;
        drawn.current.push({ p, m });
        c.fillStyle =
          m.event && m.event === selected
            ? "#ffffff"
            : lane === "dialogue"
              ? "#f4b493"
              : lane === "audio"
                ? "#74dad3"
                : "#ceff78";
        c.fillRect(p - 13, 0, 26, 16);
        c.fillRect(p, 19, 1, h - 39);
        c.beginPath();
        c.moveTo(p - 4, 16);
        c.lineTo(p + 4, 16);
        c.lineTo(p, 21);
        c.fill();
        c.fillStyle = "#081518";
        c.fillText(m.n, p - 7, 12);
      }
      c.fillStyle = "white";
      c.fillRect(x(at) * w, 19, 1.5, h - 36);
      c.beginPath();
      c.arc(x(at) * w, 20, 4, 0, 7);
      c.fill();
    }
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    draw();
    return () => observer.disconnect();
  });
  const seekMouse = (e: any) => {
    if (canPlay) {
      const p = e.clientX - e.currentTarget.getBoundingClientRect().left,
        w = e.currentTarget.clientWidth;
      const m =
        e.nativeEvent.offsetY < 21 &&
        drawn.current.find((hit) => Math.abs(hit.p - p) < 14)?.m;
      if (m?.show) {
        L([]);
        return m.show();
      }
      seek(m ? m.atMs : start + (span * p) / w);
    }
  };
  return (
    <footer>
      <div className="legend">
        <label>
          <i />
          {t("파형", "Waveform")}
        </label>
        <label>
          <i />
          {t("정숙", "Quiet")} &lt; {threshold} dBFS
        </label>
        {canPlay && !live && (
          <select
            className="lane"
            aria-label={t("파형 마커", "Waveform markers")}
            value={lane}
            onChange={(e) => {
              L([]);
              onLane(e.target.value);
            }}
          >
            <option value="default">{t("전체 구간", "Segments")}</option>
            <option value="dialogue">{t("발언 검토", "Transcript")}</option>
            <option value="audio">{t("음성 변화", "Voice")}</option>
            <option value="motion">{t("동작 변화", "Motion")}</option>
          </select>
        )}
        <strong>
          {live ? "LIVE · " : ""}
          {clock(at)} {!live && <small>/ {clock(length)}</small>}
        </strong>
        {!live && (
          <>
            <button onClick={() => Z(Math.max(1, zoom / 2))}>
              <ZoomOut />
            </button>
            <button onClick={() => Z(Math.min(128, zoom * 2))}>
              <ZoomIn />
            </button>
          </>
        )}
      </div>
      <canvas
        className="wave"
        ref={canvas}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          seekMouse(e);
        }}
        onPointerMove={(e) => e.buttons && seekMouse(e)}
      />
      <div className="controls">
        <div className="markers">
          <small>
            {lane === "default"
              ? "CLOSE-UPS"
              : t("관찰", "EVENTS") + " · " + marks.length}
          </small>
          {canPlay &&
            marks.map((m: any) => (
              <button
                key={m.n}
                title={m.note}
                onClick={
                  m.show
                    ? () => {
                        L([]);
                        m.show();
                      }
                    : () => seek(m.atMs)
                }
                aria-pressed={m.event ? m.event === selected : undefined}
                className={m.event ? "eventMark" : m.show ? "cutMark" : ""}
                onDoubleClick={
                  m.show ? undefined : () => seek(m.atMs - 5000, true)
                }
              >
                {m.n}
              </button>
            ))}
        </div>
        {live ? (
          <button className="primary" onClick={stop}>
            <Square />
            {t("종료", "End")}
          </button>
        ) : !canPlay ? (
          <small>{t("재생할 영상 없음", "No recording")}</small>
        ) : (
          <div className="transport">
            <button title="-1 frame" onClick={() => seek(at - 1000 / fps)}>
              <SkipBack />
            </button>
            <button onClick={() => seek(at - 5000)}>
              <RotateCcw />5
            </button>
            <button
              className="play"
              aria-label="Play"
              onClick={() =>
                playing ? video.current.pause() : video.current.play()
              }
            >
              {playing ? <Pause /> : <Play fill="currentColor" />}
            </button>
            <button onClick={() => seek(at + 5000)}>
              5<RotateCw />
            </button>
            <button title="+1 frame" onClick={() => seek(at + 1000 / fps)}>
              <SkipForward />
            </button>
            <select
              aria-label="speed"
              value={rate}
              onChange={(e) => {
                video.current.playbackRate = +e.target.value;
                R(+e.target.value);
              }}
            >
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => (
                <option value={n} key={n}>
                  {n}×
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="tools">
          {canPlay && (
            <>
              <button title="M" onClick={bookmark}>
                <Bookmark />
              </button>
              <button
                title="A → B"
                className={loop.length ? "active" : ""}
                onClick={() =>
                  L(
                    loop.length === 2
                      ? []
                      : loop.length === 1 && at <= loop[0]
                        ? []
                        : [...loop, at],
                  )
                }
              >
                <Repeat />
                {loop.length === 1 ? "A" : ""}
              </button>
              <Volume2 />
              <input
                aria-label="volume"
                type="range"
                min="0"
                max="1"
                step=".01"
                value={volume}
                onChange={(e) => {
                  video.current.volume = +e.target.value;
                  V(+e.target.value);
                }}
              />
            </>
          )}
          <button
            className={caption ? "active" : ""}
            onClick={() => setCaption(!caption)}
          >
            <Subtitles />
          </button>
          <button aria-label="settings" onClick={settings}>
            <Settings2 />
          </button>
          <button title="F" onClick={full}>
            <Maximize />
          </button>
        </div>
      </div>
    </footer>
  );
}
