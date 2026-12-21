import React, {
  useRef,
  useState,
  useImperativeHandle,
  useLayoutEffect,
  forwardRef,
} from "react";
import { clock, tr as t } from "./shared";
import { liveSound, type Detail } from "./observation";

type Frame = {
  track: number;
  time: number;
  detail?: Detail;
  mouth?: number;
  db?: number;
  voice?: boolean;
  shoulder?: number;
  hand?: boolean;
  quality: string;
};
const colors = ["#79c6ff", "#ffb577", "#c7ff78", "#6ce2d0"];
const fmt = (v?: number) => (v == null ? "—" : v.toFixed(1));

function Trend({
  data,
  audio,
  keys,
  range,
  seek,
}: {
  data: Frame[];
  audio?: Frame[];
  keys: string[];
  range: number[][];
  seek?: (time: number) => void;
}) {
  const end = data.at(-1)?.time ?? 0,
    start = end - 5000;
  return (
    <svg
      className="trace"
      viewBox="0 0 320 60"
      preserveAspectRatio="none"
      style={{ cursor: seek ? "crosshair" : "default" }}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const time = start + (5000 * (e.clientX - r.left)) / r.width;
        if (seek && data.length && time >= data[0].time - 100)
          seek(Math.max(0, time));
      }}
    >
      {[10, 30, 50].map((y) => (
        <path key={y} d={"M0 " + y + " H320"} stroke="#294446" />
      ))}
      {[0, 64, 128, 192, 256, 319].map((x) => (
        <path key={x} d={"M" + x + " 0 V60"} stroke="#294446" />
      ))}
      {keys.map((key, i) => {
        let path = "",
          last = -Infinity,
          tip: number[] = [];
        for (const p of key === "db" && audio ? audio : data) {
          const v =
            key === "db"
              ? p.db
              : key === "mouth"
                ? p.mouth
                : p.detail?.[
                    key as
                      "irisX" | "irisY" | "gazePitch" | "gazeYaw" | "lipOpen"
                  ];
          if (v == null) {
            last = -Infinity;
            tip = [];
            continue;
          }
          const x = (p.time - start) * 0.0635,
            y =
              56 -
              52 *
                Math.min(
                  1,
                  Math.max(0, (v - range[i][0]) / (range[i][1] - range[i][0])),
                );
          path +=
            (p.time - last > 350 ? "M" : "L") +
            x.toFixed(1) +
            " " +
            y.toFixed(1);
          last = p.time;
          tip = [x, y];
        }
        const color =
          colors[(keys[0] === "mouth" || keys[0] === "lipOpen" ? 2 : 0) + i];
        return (
          <g key={key}>
            <path d={path} stroke={color} fill="none" strokeWidth="1.8" />
            {tip.length > 0 && (
              <circle cx={tip[0]} cy={tip[1]} r={2.6} fill={color} />
            )}
          </g>
        );
      })}
    </svg>
  );
}

// Render an unannotated native-resolution crop before drawing any guides.
function crop(
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  W: number,
  H: number,
  points: number[][],
  zoom: number,
  flip: boolean,
  scan?: number,
) {
  const xs = points.map((p) => p[0] * W),
    ys = points.map((p) => p[1] * H);
  const width = Math.max(
    1,
    ((Math.max(...xs) - Math.min(...xs)) * 1.65) / zoom,
  );
  const height = (width * canvas.height) / canvas.width;
  const x = (Math.max(...xs) + Math.min(...xs) - width) / 2,
    y = (Math.max(...ys) + Math.min(...ys) - height) / 2;
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.fillStyle = "#061215";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.save();
  if (flip) {
    c.translate(canvas.width, 0);
    c.scale(-1, 1);
  }
  c.imageSmoothingEnabled = zoom < 2;
  c.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
  c.restore();
  const line: number[] = [];
  if (scan != null) {
    const row = Math.round(((canvas.height - 1) * scan) / 100);
    const px = c.getImageData(0, row, canvas.width, 1).data;
    for (let i = 0; i < px.length; i += 4)
      line.push(
        Math.round(0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]),
      );
    c.strokeStyle = "#d9ff89";
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, row);
    c.lineTo(canvas.width, row);
    c.stroke();
  } else if (points.length > 6) {
    c.beginPath();
    c.strokeStyle = "#86f2da";
    c.lineWidth = 1.5;
    for (const p of points)
      c.lineTo(
        ((p[0] * W - x) * canvas.width) / width,
        ((p[1] * H - y) * canvas.height) / height,
      );
    c.closePath();
    c.stroke();
  }
  return { line, pixels: Math.round(width) };
}

export type ScopeHandle = {
  audio: (rows: any[], end: number) => void;
  frame: (
    row: Frame,
    f: any,
    src: CanvasImageSource,
    w: number,
    h: number,
  ) => void;
  clear: () => void;
};
export const Scope = forwardRef<
  ScopeHandle,
  {
    close: () => void;
    redraw: () => void;
    seek?: (time: number) => void;
    neural: boolean;
    quote?: string;
  }
>(function Scope({ neural, close, redraw, seek, quote }, ref) {
  const eye = useRef<HTMLCanvasElement>(null),
    lip = useRef<HTMLCanvasElement>(null);
  const [side, setSide] = useState<number | null>(null),
    [zoom, setZoom] = useState(1),
    [flip, setFlip] = useState(false),
    [scan, setScan] = useState(50);
  function eyeSide(d?: Detail) {
    if (d?.eyeL == null && d?.eyeR != null) return 1;
    if (d?.eyeR == null && d?.eyeL != null) return 0;
    return side ?? ((d?.yaw ?? 0) < -20 ? 1 : 0);
  }
  const history = useRef<Frame[]>([]);
  const liveAudio = useRef<{ rows: any[]; end: number } | null>(null);
  const strip = useRef<{ time: number; url: string }[]>([]);
  const brightness = useRef<HTMLDetailsElement>(null);
  const [read, setRead] = useState<{
    row?: Frame;
    line: number[];
    pixels: number;
  }>({ line: [], pixels: 0 });
  function clear() {
    for (const el of [eye.current, lip.current])
      el?.getContext("2d")?.clearRect(0, 0, el.width, el.height);
    history.current = [];
    strip.current = [];
    setRead({ line: [], pixels: 0 });
  }
  useImperativeHandle(ref, () => ({
    clear,
    audio(rows, end) {
      liveAudio.current = { rows, end };
      const newest = history.current.at(-1);
      if (newest) setRead((old) => ({ ...old, row: newest }));
    },
    frame(row, f, src, w, h) {
      const last = history.current.at(-1);
      if (
        last &&
        (last.track !== row.track ||
          last.time > row.time ||
          row.time - last.time > 5000)
      ) {
        history.current = [];
        strip.current = [];
      }
      if (last?.time === row.time) history.current.pop();
      history.current = history.current.filter(
        (p) => row.time - p.time <= 5000,
      );
      history.current.push(row);
      if (
        !f?.eyes ||
        !row.detail ||
        (row.quality !== "usable" &&
          row.quality !== "side" &&
          row.quality !== "partial" &&
          row.quality !== "small")
      ) {
        clear();
        setRead({ row, line: [], pixels: 0 });
        return;
      }
      if (seek) {
        strip.current = strip.current.filter((x) => row.time - x.time < 5000);
        if (
          !strip.current.length ||
          row.time - strip.current.at(-1)!.time >= 1000
        ) {
          const thumb = document.createElement("canvas");
          thumb.width = 128;
          thumb.height = 72;
          const ctx = thumb.getContext("2d")!;
          const scale = Math.min(128 / w, 72 / h);
          ctx.drawImage(
            src,
            (128 - w * scale) / 2,
            (72 - h * scale) / 2,
            w * scale,
            h * scale,
          );
          strip.current.push({
            time: row.time,
            url: thumb.toDataURL("image/jpeg", 0.78),
          });
        }
      }
      const index = eyeSide(row.detail);
      const showEye = (index ? row.detail.eyeR : row.detail.eyeL) != null;
      if (!showEye) eye.current!.getContext("2d")!.clearRect(0, 0, 360, 190);
      const info = !showEye
        ? { line: [], pixels: 0 }
        : crop(
            eye.current!,
            src,
            w,
            h,
            f.eyes[index],
            zoom,
            flip,
            brightness.current?.open ? scan : undefined,
          );
      if (row.mouth == null && row.detail.lipOpen == null)
        lip.current!.getContext("2d")!.clearRect(0, 0, 288, 190);
      else crop(lip.current!, src, w, h, f.lips, 1, false);
      setRead({ row, ...info });
    },
  }));
  useLayoutEffect(() => {
    redraw();
  }, [side, zoom, flip, scan]);
  const { row, line, pixels } = read,
    d = row?.detail;
  const audio = liveAudio.current;
  const samples: Frame[] = [];
  if (row && audio && !seek) {
    const end = Math.min(audio.end, Math.floor(row.time / 20) * 20);
    for (let time = end; time >= Math.max(0, row.time - 5000); time -= 40) {
      const value = liveSound(audio.rows, audio.end, time);
      if (value.db == null) break;
      samples.push({ ...row, time, ...value });
    }
    samples.reverse();
  }
  const sound = samples.at(-1) ?? (row?.db != null ? row : undefined);
  return (
    <aside className="scope">
      <div className="scopeTop">
        <b>
          {t("정밀 관찰", "Detail view")}　{row?.track ? "P" + row.track : ""}
        </b>
        <time>{clock(row?.time || 0)}</time>
        <button
          onClick={close}
          aria-label={t("정밀 관찰 닫기", "Close details")}
        >
          ×
        </button>
      </div>
      <div className="scopeTools">
        {[t("왼눈", "Left"), t("오른눈", "Right")].map((name, i) => (
          <button
            key={i}
            aria-pressed={eyeSide(d) === i}
            disabled={!!d && (i ? d.eyeR : d.eyeL) == null}
            onClick={() => setSide(i)}
          >
            {name}
          </button>
        ))}
        {[1, 2, 4].map((n) => (
          <button key={n} aria-pressed={zoom === n} onClick={() => setZoom(n)}>
            {n}×
          </button>
        ))}
        <button aria-pressed={flip} onClick={() => setFlip(!flip)}>
          {t("눈 반전", "Flip eye")}
        </button>
      </div>
      <div className="scopeImages">
        <div>
          <canvas width={360} height={190} ref={eye} />
          <small>
            {t("눈", "Eye")} · {pixels || "—"} px
          </small>
        </div>
        <div>
          <canvas width={288} height={190} ref={lip} />
          <small>
            {d?.lipOpen != null
              ? t("입술 · 제한", "Lips · limited")
              : t("입술", "Lips")}{" "}
            · {fmt(row?.mouth ?? d?.lipOpen)}%
          </small>
        </div>
      </div>
      <details ref={brightness} onToggle={redraw}>
        <summary>
          {t("눈 확대 영상 밝기", "Eye brightness")} · {scan}%
        </summary>
        <input
          aria-label={t("밝기 측정선", "Scan row")}
          type="range"
          value={scan}
          min="0"
          max="100"
          onChange={(e) => setScan(+e.target.value)}
        />
        <svg viewBox="0 0 360 48" className="trace" preserveAspectRatio="none">
          <polyline
            points={line
              .map((v, i) => i + "," + (47 - (v * 46) / 255))
              .join(" ")}
            fill="none"
            stroke={colors[2]}
          />
        </svg>
        <small>
          {t(
            "선 위의 밝기 0–255 · 확대해도 원본 해상도는 그대로입니다.",
            "Row brightness 0–255 · zoom cannot restore missing detail.",
          )}
        </small>
      </details>
      <div className="scopeHeading">
        <b>{neural ? "MobileGaze · 3D" : t("홍채 상대 위치", "Iris offset")}</b>
        <span>
          {neural
            ? t("원본 기준 °", "Source °")
            : t("원본 눈 폭 대비 %", "% eye width")}
        </span>
      </div>
      <div className="traceLabels">
        <span style={{ color: colors[0] }}>
          ● {t("수평", "Horizontal")} {fmt(neural ? d?.gazeYaw : d?.irisX)}
        </span>
        <span style={{ color: colors[1] }}>
          ● {t("수직", "Vertical")} {fmt(neural ? d?.gazePitch : d?.irisY)}
        </span>
      </div>
      <Trend
        data={history.current}
        keys={neural ? ["gazeYaw", "gazePitch"] : ["irisX", "irisY"]}
        range={
          neural
            ? [
                [-90, 90],
                [-90, 90],
              ]
            : [
                [-35, 35],
                [-35, 35],
              ]
        }
        seek={seek}
      />
      <small>
        {(neural ? d?.gazeYaw : d?.irisX) == null
          ? t(
              "측정 보류 · 얼굴 각도, 눈 해상도와 가림을 확인하세요.",
              "Unavailable · check pose, resolution and occlusion.",
            )
          : t(
              "원본 오른쪽·아래가 + 방향입니다. 응시 대상은 알 수 없습니다.",
              "Positive right/down in source. Target unknown.",
            )}
      </small>
      <div className="scopeHeading">
        <b>{t("입 움직임과 소리", "Mouth and audio")}</b>
        <span>
          {sound?.voice == null
            ? t("음성 정보 없음", "No audio data")
            : sound.voice
              ? t("혼합 음성 감지", "Speech detected")
              : t("음성 미검출", "No speech detected")}
        </span>
      </div>
      <div className="traceLabels">
        <span style={{ color: colors[2] }}>
          ●{" "}
          {d?.lipOpen != null
            ? t("간격 · 제한", "Gap · limited")
            : t("입 벌림", "Opening")}{" "}
          {fmt(row?.mouth ?? d?.lipOpen)}%
        </span>
        <span style={{ color: colors[3] }}>
          ●{" "}
          {sound && row && sound.time < row.time
            ? "−" + (row.time - sound.time) + " ms · "
            : ""}
          {fmt(sound?.db)} dBFS
        </span>
      </div>
      <Trend
        data={history.current}
        audio={samples.length ? samples : undefined}
        keys={[d?.lipOpen != null ? "lipOpen" : "mouth", "db"]}
        range={[
          [0, 60],
          [-80, 0],
        ]}
        seek={seek}
      />
      <small>
        {seek
          ? t(
              "최근 5초 · 그래프를 눌러 해당 시각으로 이동",
              "Last 5 s · click a graph to seek",
            )
          : t("최근 5초", "Last 5 s")}{" "}
        · {t("화자 확인 필요", "Verify speaker")}
      </small>
      {seek && (
        <div className="scopeStrip">
          {strip.current.map((x) => (
            <button
              key={x.time}
              title={clock(x.time)}
              onClick={() => seek(x.time)}
            >
              <img alt="" src={x.url} />
              <span>{clock(x.time).slice(0, -3)}</span>
            </button>
          ))}
        </div>
      )}
      {row && (
        <div className="scopeStatus">
          {t("머리 좌우", "Yaw")} {fmt(d?.yaw)}° · {t("상하", "Pitch")}{" "}
          {fmt(d?.pitch)}° · {t("어깨", "Shoulders")} {fmt(row.shoulder)}°
          {d?.handOverlap
            ? t(" · 손 겹침", " · Hand overlap")
            : row.hand
              ? t(" · 손 검출", " · Hand detected")
              : ""}
        </div>
      )}
      {quote && <p>“{quote}”</p>}
    </aside>
  );
});
