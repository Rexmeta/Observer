import { projectGaze, gazeRay, paintGaze } from "./gaze";
import { Scope, type ScopeHandle } from "./Scope";
import { faceNames } from "./FaceMetrics";
import { OverlayFilter } from "./stabilize";
import { observe, voiceAt, liveSound } from "./observation";
import React, { useEffect, useRef, useState } from "react";
import { api, tr, clock } from "./shared";
import { CutView, measure } from "./cuts";
type P = number[];
const lime = "#ceff78",
  mint = "#74dad3",
  peach = "#f4b493";
function line(c: CanvasRenderingContext2D, col: string, ...points: P[]) {
  c.strokeStyle = c.fillStyle = col;
  c.beginPath();
  points.forEach(([x, y]) => c.lineTo(x, y));
  c.stroke();
}
function dot(c: CanvasRenderingContext2D, [x, y]: P) {
  c.beginPath();
  c.arc(x, y, 3, 0, 7);
  c.fill();
}
function corners(
  c: CanvasRenderingContext2D,
  [x, y, r, b]: P,
  col: string,
  size: number,
) {
  for (const i of [x, r])
    for (const j of [y, b])
      line(
        c,
        col,
        [i + (i === x ? size : -size), j],
        [i, j],
        [i, j + (j === y ? size : -size)],
      );
}
function setup(canvas: HTMLCanvasElement) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    d = devicePixelRatio;
  canvas.width = w * d;
  canvas.height = h * d;
  const c = canvas.getContext("2d")!;
  c.scale(d, d);
  c.lineWidth = 1.6;
  c.font = "bold 13px monospace";
  return { w, h, c };
}
function position(f: any) {
  const [l, r, , , u, v, n] = f.pts;
  const dx = r[0] - l[0],
    dy = (r[1] - l[1]) * f.ratio;
  return (
    (((u[1] + v[1]) / 2 - n[1]) * f.ratio * dx -
      ((u[0] + v[0]) / 2 - n[0]) * dy) /
    (dx * dx + dy * dy)
  );
}
export function Tracking({
  video,
  neural,
  setNeural,
  seek,
  quote,
  at,
  session,
  mirror,
  body,
  hands,
  live,
  onFlag,
  observationBuffer,
  monitor,
  audioEnd,
  notify,
  visible,
  rows,
  cuts,
  save,
  open,
  view,
}: any) {
  const [center, setCenter] = useState<{ id: number; v: number[] } | null>(
    null,
  );
  const recent = useRef<{ id: number; v: number[]; time: number }[]>([]);
  const [canCenter, setCanCenter] = useState(false);
  const [gazeError, setGazeError] = useState(false);
  const [showGaze, setGaze] = useState(true);
  const [inspect, inspectMode] = useState(false);
  const scope = useRef<ScopeHandle>(null);
  const overlay = useRef<HTMLCanvasElement>(null),
    eyes = useRef<HTMLCanvasElement>(null),
    mouth = useRef<HTMLCanvasElement>(null);
  const [status, set] = useState("…"),
    [compare, show] = useState<any>(null);
  const [people, list] = useState<number[]>([]),
    [focus, select] = useState(0),
    [zoom, Z] = useState(false);

  const state = useRef<any>({
    tracks: [],
    seq: Object.values(session.observations || {}).reduce<number>(
      (m, x: any) => Math.max(m, x.track),
      Math.max(0, ...cuts.map((x: any) => x.person)),
    ),
    id: 0,
    locked: false,
  });
  const controls = useRef<any>({});
  const refs = useRef<any>({});
  refs.current = {
    center,
    showGaze,
    rows,
    words: session.words,
    cuts,
    zoom,
    audioEnd,
  };
  useEffect(() => {
    if (!live || !audioEnd) return;
    // Worklet batches can arrive after the associated video frame.
    for (const row of observationBuffer.current.values()) {
      if (row.voice == null && row.time <= audioEnd)
        row.voice = liveSound(rows, audioEnd, row.time).voice;
    }
    scope.current?.audio(rows, audioEnd);
  }, [live, rows, audioEnd]);
  function capture(kind: string, manual: boolean) {
    const st = state.current,
      item = st.latest;
    if (!item || live || !session.ready || !visible) return;
    const id = [
      item.time,
      kind,
      ...item.face.box.map((v: number) => Math.round(v * 100)),
    ].join("-");
    if (!refs.current.cuts.some((x: any) => x.id === id)) {
      const cut = {
        ...item,
        kind,
        id,
        word:
          kind === "repeat"
            ? refs.current.words.find(
                (w: any) =>
                  !w.withdrawn && w.startMs <= item.time && w.endMs > item.time,
              )?.revision
            : null,
        history: st.history.slice(-80),
      };
      refs.current.cuts = [...refs.current.cuts, cut];
      save((old: any[]) => [...old, cut].sort((a, b) => a.time - b.time));
      api(session.id + "/cut", cut).catch(() => {
        save((old: any[]) => old.filter((x) => x.id !== id));
        set(tr("저장 실패", "Save failed"));
      });
    }
    if (manual) {
      video.current.pause();
      view(id);
    }
    return id;
  }
  const cache = useRef<any>(session.tracking || {}),
    frames = useRef<any[]>([]);
  const time = useRef(at);
  time.current = at;
  useEffect(() => {
    const v = video.current as HTMLVideoElement;
    if (!v || !visible) return;
    const st = state.current;
    if (st.live !== live) {
      st.live = live;
      st.tracks = [];
      st.id = 0;
      st.locked = false;
      st.latest = null;
      st.key = null;
      list([]);
      select(0);
      Z(false);
    }
    const worker = new Worker(new URL("./vision.ts", import.meta.url), {
      type: "module",
    });
    let busy = false,
      dead = false,
      failed = false,
      generation = 0,
      last: any = null,
      locked = false,
      candidates: any[] = [],
      current = -1,
      raf = 0,
      pending: any = {},
      lastShown = -1;
    const display = new OverlayFilter(),
      direction = new OverlayFilter();
    function flush() {
      if (!live && Object.keys(pending).length) {
        api(session.id + "/track", pending).catch(() => {});
        pending = {};
      }
    }
    const timer = setInterval(flush, 3000);
    const main = overlay.current!;
    function clear() {
      for (const el of [main, eyes.current, mouth.current]) if (el) setup(el);
    }
    const maxAge = neural ? 450 : 200;
    function draw(t: number, data: any, source: CanvasImageSource = v) {
      if (dead || Math.abs(t - current) > (live ? 450 : maxAge)) return;
      clear();
      const { w, h, c } = setup(main),
        W = v.videoWidth,
        H = v.videoHeight;
      const faces = [...data.faces].sort((a, b) => a.box[0] - b.box[0]);
      const prior = st.tracks as any[];
      const center = (p: any) => [
        (p.box[0] + p.box[2]) / 2,
        (p.box[1] + p.box[3]) / 2,
      ];
      const nearby = (f: any, p: any) =>
        Math.hypot(
          center(f)[0] - center(p)[0],
          ((center(f)[1] - center(p)[1]) * H) / W,
        ) <
        (p.box[2] - p.box[0]) * 0.42;
      const tracks = faces.map((f: any) => {
        const hits = prior.filter((p) => nearby(f, p));
        const match =
          hits.length === 1 &&
          faces.filter((q: any) => nearby(q, hits[0])).length === 1;
        return { ...f, ratio: H / W, id: match ? hits[0].id : ++st.seq };
      });
      if (st.restore) {
        const target = st.restore;
        st.restore = null;
        const hits = tracks.filter((p: any) => nearby(p, target.face));
        if (hits.length === 1) {
          st.id = hits[0].id;
          st.locked = false;
          refs.current.zoom = true;
          Z(true);
        } else st.locked = true;
      }
      st.tracks = tracks;
      if (st.id && !tracks.some((p: any) => p.id === st.id)) {
        st.locked = true;
        st.id = 0;
        Z(false);
      }
      if (!st.id && tracks.length > 1) st.locked = true;
      if (!st.locked && !st.id && tracks.length === 1) st.id = tracks[0].id;
      const f = tracks.find((p: any) => p.id === st.id);
      const ids = tracks
        .map((p: any) => p.id)
        .sort((a: number, b: number) => a - b);
      if (st.key !== ids.join() || st.shown !== st.id) {
        list(ids);
        select(st.id);
        st.key = ids.join();
        st.shown = st.id;
      }
      let s = Math.min(w / W, h / H),
        x = (w - W * s) / 2,
        y = (h - H * s) / 2;
      const observation = observe(data, f, W, H, f?.id || 0);
      const stable = observation.quality === "usable";
      const gaze = observation.detail;
      const vector = neural
        ? gaze?.gazeYaw != null && gaze.gazePitch != null
          ? projectGaze(gaze.gazeYaw, gaze.gazePitch)
          : null
        : gaze?.irisX != null && gaze.irisY != null
          ? [gaze.irisX, gaze.irisY]
          : null;
      // Only calibrate the display, never the measurements or report.
      if (
        recent.current.at(-1)?.time !== t &&
        vector &&
        stable &&
        Math.abs(gaze?.yaw ?? 90) < 15 &&
        Math.abs(gaze?.pitch ?? 90) < 18
      ) {
        recent.current = recent.current.filter(
          (p) => p.id === f.id && t > p.time && t - p.time < 850,
        );
        recent.current.push({ id: f.id, v: vector, time: t });
      } else if (!vector || !stable || recent.current.at(-1)?.time !== t)
        recent.current = [];
      setCanCenter(recent.current.length >= 3);
      const valid = !!vector;
      setGazeError(!!data.gazeError);
      direction.begin(f?.id || 0, t, !valid);
      display.begin(f?.id || 0, t, !stable);
      const smooth = (p: P) => p.map((v, i) => display.point(v, i % 2 ? H : W));
      const displayBox = stable ? smooth(f.box) : f?.box;
      if (f && refs.current.zoom) {
        const [l, u, r, d] = displayBox;
        s = Math.max(
          s,
          Math.min(w / (W * (r - l) * 1.65), h / (H * (d - u) * 1.42)),
        );
        const center = (l + r) / 2;
        x = w / 2 - (mirror ? 1 - center : center) * W * s;
        y = h / 2 - ((u + d) / 2) * H * s;
        c.fillStyle = "#02090a";
        c.fillRect(0, 0, w, h);
        c.save();
        c.translate(x + (mirror ? W * s : 0), y);
        c.scale(mirror ? -1 : 1, 1);
        c.drawImage(source, 0, 0, W * s, H * s);
        c.restore();
      }
      const point = ([a, b]: P) => [
        x + (mirror ? 1 - a : a) * W * s,
        y + b * H * s,
      ];
      const rect = ([a, b, r, d]: P) => [
        ...point([mirror ? r : a, b]),
        ...point([mirror ? a : r, d]),
      ];

      if (data.low) onFlag("low light");
      if (data.shift) onFlag("possible camera motion");
      const markers = stable ? f.pts.map(smooth) : null;
      display.endFace(data.shoulder != null);
      for (const path of data.lines) {
        const body = stable && path.length === 6 && data.shoulder != null;

        line(c, mint, ...path.map((p: P) => point(body ? smooth(p) : p)));
      }
      candidates = tracks.map((p: any) => ({
        ...p,
        screen: rect(p === f ? displayBox : p.box),
      }));
      for (const p of candidates) {
        if (p !== f && p.id !== st.id) corners(c, p.screen, mint, 14);
        const [left, top] = p.screen;
        c.fillStyle = p.id === st.id ? lime : mint;
        c.fillRect(left, Math.max(1, top - 23), 45, 21);
        c.fillStyle = "#081518";
        c.fillText("P" + p.id, left + 5, Math.max(1, top - 23) + 15);
      }
      function makeRay(a: P, b: P) {
        const offset =
          refs.current.center?.id === f.id ? refs.current.center.v : [0, 0];
        const ray =
          refs.current.showGaze && valid
            ? gazeRay(
                a,
                b,
                direction.point(vector![0], 0.5) - offset[0],
                direction.point(vector![1], 0.5) - offset[1],
                mirror,
                [
                  Math.max(0, x),
                  Math.max(0, y),
                  Math.min(w, x + W * s),
                  Math.min(h - 43, y + H * s),
                ],
                neural,
              )
            : undefined;
        return ray;
      }
      const sound = refs.current.rows;
      const index = Math.floor(t / 20);
      const { db, voice } = live
        ? liveSound(sound, refs.current.audioEnd, t)
        : { db: sound[index]?.[0], voice: voiceAt(sound, index) };
      const measured = { ...observation, voice };
      scope.current?.frame(
        { ...measured, shoulder: data.shoulder, db },
        f,
        source,
        W,
        H,
      );
      monitor.frame({ ...measured, shoulder: data.shoulder });
      observationBuffer.current.set(Math.floor(t / 200), measured);
      if (data.degraded) onFlag("secondary detector unavailable");
      if (f && observation.quality !== "usable") {
        corners(c, rect(f.box), lime, 12);
        if (gaze && f.pts) {
          const [a, b] = f.pts.map(point);
          const ray = makeRay(a, b);
          if (ray)
            paintGaze(c, a, b, ray, [
              (gaze.eyeL ?? 0) >= 13,
              (gaze.eyeR ?? 0) >= 13,
            ]);
          if (gaze.lipOpen != null)
            line(c, peach, ...f.lips.map(point), point(f.lips[0]));
          for (const i of [0, 1])
            if ((i ? gaze.browR : gaze.browL) != null)
              line(c, mint, ...f.brows[i].map(point));
        }
        if (st.latest) notify(null);
        st.latest = null;
        st.history = [];
        last = null;
        frames.current = [];
        lastShown = t;
        set(
          (observation.detail &&
          Object.keys(observation.detail).some((k) => k !== "handOverlap")
            ? tr("제한 측정", "Limited")
            : tr("위치만 추적", "Position only")) +
            " · " +
            observation.quality,
        );
        return;
      }
      locked = st.locked;
      if (!f || f.id !== last?.id) {
        if (st.latest) notify(null);
        st.latest = null;
        st.history = [];
        frames.current = [];
        last = null;
        lastShown = -1;
      }
      if (!f) {
        last = null;
        lastShown = -1;
        frames.current = [];

        set(
          locked ? tr("얼굴 선택", "Select face") : tr("얼굴 없음", "No face"),
        );
        return;
      }
      f.ratio = H / W;
      const delta =
        last &&
        frames.current.length >= 2 &&
        t > lastShown &&
        t - lastShown < 200
          ? Math.abs(position(f) - position(last)) * 100
          : null;
      const { eyeGap, browGap, lipGap } = monitor.last || {};
      const sample = { ...measure(f, t), eyeGap, browGap, lipGap };
      if (t !== lastShown) {
        if (t < lastShown || t - lastShown > 300) st.history = [];
        const history = st.history as any[];
        history.push(sample);
        if (history.length > 120) history.shift();
        st.latest = {
          face: f,
          person: f.id,
          time: t,
          detail: observation.detail,
        };
        const prev = history.find((p) => t - p.t <= 600);
        if (
          !data.low &&
          !data.shift &&
          prev &&
          t - prev.t >= 240 &&
          history.length >= 4 &&
          (!st.cool || Math.abs(t - st.cool) > 2500)
        ) {
          const word = refs.current.words.find(
            (a: any) => !a.withdrawn && a.startMs <= t && t < a.endMs,
          );
          const end = live
            ? Math.min(
                refs.current.rows.length,
                refs.current.rows.length +
                  Math.floor((t - refs.current.audioEnd) / 20),
              )
            : Math.floor(t / 20);
          const audio =
            end > 0 ? refs.current.rows.slice(Math.max(0, end - 30), end) : [];
          const hz = audio
            .filter((r: any) => r[2] && r[1])
            .map((r: any) => r[1])
            .sort((a: number, b: number) => a - b);
          const prior = history.at(-2);
          const changed = (["eyeGap", "browGap", "lipGap"] as const).find(
            (key) => {
              const now = sample[key];
              const limit = key === "eyeGap" ? 10 : 5;
              if (
                now == null ||
                prior?.[key] == null ||
                prev[key] == null ||
                t - prior.t > 250
              )
                return false;
              const diff = now - prev[key];
              return (
                Math.abs(diff) >= limit &&
                (prior[key] - prev[key]) * Math.sign(diff) >= limit
              );
            },
          );
          const kind =
            changed ||
            (Math.abs(sample.tilt - prev.tilt) > 7
              ? "tilt"
              : sample.brow - prev.brow > 5
                ? "brow"
                : Math.abs(sample.mouth - prev.mouth) > 10
                  ? "mouth"
                  : word &&
                      word.startMs >= prev.t &&
                      /(?:^|\s)([^\s,.!?]+(?:\s+[^\s,.!?]+)?)[,.!?]*\s+\1(?=[,.!?\s]|$)/iu.test(
                        word.text,
                      )
                    ? "repeat"
                    : hz.length >= 15 &&
                        audio.at(-1)?.[1] > hz[Math.floor(hz.length / 2)] * 1.35
                      ? "pitch"
                      : "");
          if (kind) {
            const id = capture(kind, false);
            const names: Record<string, string> = {
              ...faceNames,
              tilt: tr("눈 연결선 기울기", "Eye line"),
              brow: tr("눈썹 높이", "Brow height"),
              mouth: tr("입술 간격", "Lip opening"),
              repeat: tr("표현 반복", "Repeated phrase"),
              pitch: tr("혼합 음성 높이", "Mixed pitch"),
            };
            const delta =
              kind === "repeat"
                ? 0
                : kind === "pitch"
                  ? audio.at(-1)[1] - hz[Math.floor(hz.length / 2)]
                  : (sample as any)[kind] - prev[kind];
            const label =
              names[kind] +
              (kind === "repeat"
                ? ""
                : " Δ " +
                  (delta > 0 ? "+" : "") +
                  delta.toFixed(1) +
                  (kind === "tilt"
                    ? "°"
                    : kind === "pitch"
                      ? " Hz"
                      : kind === "eyeGap"
                        ? " EAR ×100"
                        : "% IOD"));
            notify({
              id,
              time: t,
              track: f.id,
              kind,
              label,
              delta,
              context: !!word,
            });
            st.cool = t;
          }
        }
      }
      last = f;
      lastShown = t;
      const box = rect(displayBox),
        [a, b, l, r, u, d] = markers.map(point);
      corners(c, box, lime, Math.min(28, (box[2] - box[0]) * 0.13));
      const ray = makeRay(a, b);
      if (!ray) {
        line(c, mint, a, b);
        dot(c, a);
        dot(c, b);
      }
      const angle =
        ((Math.atan2(b[1] - a[1], Math.abs(b[0] - a[0])) * 180) / Math.PI) *
        (mirror ? -1 : 1);
      const deg = (angle > 0 ? "+" : "") + angle.toFixed(1) + "°";
      let m = [(u[0] + d[0]) / 2, (u[1] + d[1]) / 2];
      corners(
        c,
        [
          Math.min(l[0], r[0]) - 7,
          Math.min(u[1], d[1]) - 12,
          Math.max(l[0], r[0]) + 7,
          Math.max(u[1], d[1]) + 12,
        ],
        peach,
        8,
      );
      dot(c, m);
      function label(p: P, col: string, text: string, dy: number) {
        const dir = w - box[2] > box[0] ? 1 : -1,
          xx = Math.max(
            40,
            Math.min(w - 40, (dir > 0 ? box[2] : box[0]) + dir * 36),
          ),
          yy = Math.max(45, Math.min(h - (w < 500 ? 62 : 40), p[1] + dy));
        line(c, col, p, [xx - dir * 35, yy], [xx, yy]);
        c.fillStyle = "#081518db";
        c.fillRect(xx - 32, yy - 12, 64, 24);
        c.fillStyle = col;
        c.textAlign = "center";
        c.fillText(text, xx, yy + 5);
      }
      if (ray)
        paintGaze(c, a, b, ray, [
          (gaze?.eyeL ?? 0) >= 13,
          (gaze?.eyeR ?? 0) >= 13,
        ]);
      else label(a[0] > b[0] === w - box[2] > box[0] ? a : b, mint, deg, -37);
      label(m, peach, "MOUTH", 34);
      if (scope.current) {
        frames.current = [];
        return;
      }
      const snaps = [eyes.current!, mouth.current!].map((el, i) => {
        const { c, w, h } = setup(el),
          [p, q] = i ? [l, r] : [a, b],
          k = w / Math.max(1, Math.abs(q[0] - p[0]) * (i ? 1.75 : 1.65));
        const cx = (p[0] + q[0]) / 2,
          cy = (p[1] + q[1]) / 2;
        c.save();
        c.translate(w / 2, h / 2);
        c.scale(k * (mirror ? -1 : 1), k);
        c.drawImage(
          source,
          mirror ? cx - x - W * s : x - cx,
          y - cy,
          W * s,
          H * s,
        );
        c.restore();
        const map = ([xx, yy]: P) => [
          w / 2 + (xx - cx) * k,
          h / 2 + (yy - cy) * k,
        ];
        line(c, i ? peach : mint, map(p), map(q));
        dot(c, map(p));
        dot(c, map(q));
        if (i) {
          dot(c, map(u));
          dot(c, map(d));
        }
        c.fillStyle = "#081518dc";
        c.fillRect(0, h - 23, w, 23);
        c.fillStyle = i ? peach : mint;
        c.fillText(
          i ? "Δ " + (delta == null ? "—" : delta.toFixed(1) + "% IOD") : deg,
          9,
          h - 7,
        );
        return el.toDataURL("image/jpeg", 0.85);
      });
      if (t !== frames.current.at(-1)?.t)
        frames.current = [...frames.current.slice(-11), { t, snaps }];
      set(data.low ? tr("저조도", "Low light") : "Landmark tracking");
    }
    worker.onerror = (err) => {
      console.error(err.message);
      failed = true;
      set("Model offline");
      clear();
    };
    worker.onmessage = ({ data }) => {
      busy = false;
      if (data.error) {
        console.error(data.error);
        failed = true;
        set("Model offline");
        clear();
        return;
      }
      const snapshot = data.bitmap;
      delete data.bitmap;
      if (data.generation !== generation || dead) {
        snapshot.close();
        if (!dead && v.paused) redraw();
        return;
      }
      if (!live) {
        cache.current[data.time] = data;
        pending[data.time] = data;
      }
      draw(data.time, data, snapshot);
      snapshot.close();
      if (v.paused && data.time !== current) tick(current);
    };
    async function tick(t: number) {
      if (dead || failed || v.readyState < 2 || t < 0 || v.seeking) return;
      current = t;
      if (lastShown >= 0 && Math.abs(t - lastShown) > maxAge) {
        clear();
        lastShown = -1;
      }
      const found = cache.current[t];
      if (
        found &&
        found.version === 5 &&
        found.neural === neural &&
        (!neural || (found.faces.length === 1 && !found.gazeError)) &&
        found.body === body &&
        found.hands === hands
      ) {
        draw(t, found);
        return;
      }
      if (busy) return;
      busy = true;
      const gen = generation;
      try {
        const bitmap = await createImageBitmap(v);
        if (!dead)
          worker.postMessage(
            {
              bitmap,
              time: t,
              generation: gen,
              body,
              hands,
              neural,
              target:
                neural && st.tracks.length > 1
                  ? st.tracks.find((p: any) => p.id === st.id)?.box
                  : undefined,
            },
            [bitmap],
          );
      } catch {
        busy = false;
      }
    }
    let origin: number | undefined;
    function loop(_: number, meta: VideoFrameCallbackMetadata) {
      if (dead) return;
      const mediaMs = Math.round(meta.mediaTime * 1000);
      if (live && origin === undefined) origin = mediaMs - time.current;
      tick(live ? Math.max(0, mediaMs - origin!) : mediaMs);
      raf = v.requestVideoFrameCallback(loop);
    }
    function reset() {
      scope.current?.clear();
      recent.current = [];
      setCenter(null);
      setCanCenter(false);
      monitor.reset();
      notify(null);
      generation++;
      clear();
      st.locked = st.locked || candidates.length > 1;
      st.tracks = [];
      st.latest = null;
      st.id = 0;
      st.key = null;
      candidates = [];
      list([]);
      select(0);
      Z(false);
      last = null;
      lastShown = -1;
      frames.current = [];
    }
    function redraw() {
      tick(live ? time.current : Math.round(v.currentTime * 1000));
    }
    function click(e: MouseEvent) {
      const j = candidates.findIndex(
        ({ screen: [x, y, r, b] }) =>
          e.offsetX >= x && e.offsetX <= r && e.offsetY >= y && e.offsetY <= b,
      );
      if (j >= 0) {
        controls.current.choose(candidates[j].id);
      }
    }
    controls.current = {
      redraw: () => tick(current >= 0 ? current : time.current),
      choose: (id: number) => {
        if (!st.tracks.some((p: any) => p.id === id)) return;
        if (id !== st.id) {
          setCenter(null);
          recent.current = [];
          setCanCenter(false);
        }
        notify(null);
        st.id = id;
        st.locked = false;
        st.latest = null;
        last = null;
        frames.current = [];
        refs.current.zoom = true;
        Z(true);
        tick(current);
      },
      toggle: () => {
        refs.current.zoom = !refs.current.zoom;
        Z(refs.current.zoom);
        tick(current);
      },
    };
    const resize = new ResizeObserver(() => tick(current));
    resize.observe(main);
    main.addEventListener("click", click);
    v.addEventListener("seeking", reset);
    v.addEventListener("loadeddata", redraw);
    v.addEventListener("seeked", redraw);
    raf = v.requestVideoFrameCallback(loop);
    redraw();
    return () => {
      monitor.reset();
      dead = true;
      flush();
      clearInterval(timer);
      worker.terminate();
      resize.disconnect();
      main.removeEventListener("click", click);
      v.cancelVideoFrameCallback(raf);
      v.removeEventListener("seeking", reset);
      v.removeEventListener("loadeddata", redraw);
      v.removeEventListener("seeked", redraw);
    };
  }, [mirror, body, hands, visible, session.ready, live, neural]);
  useEffect(() => {
    if (!inspect && visible) controls.current.redraw?.();
  }, [inspect]);
  useEffect(() => {
    if (visible) controls.current.redraw?.();
  }, [showGaze, center]);
  return (
    <>
      <canvas className="overlay" ref={overlay} hidden={!visible} />
      {visible && (
        <div className="focusbar">
          {(session.ready || live) && (
            <button
              aria-pressed={inspect}
              onClick={() => inspectMode(!inspect)}
            >
              {tr("정밀 관찰", "Detail view")}
            </button>
          )}
          {(session.ready || live) && (
            <button
              aria-pressed={showGaze}
              title={
                neural
                  ? tr(
                      "얼굴 기반 시선 방향 · 응시 대상은 알 수 없습니다.",
                      "Face-based estimate, not a gaze target.",
                    )
                  : tr(
                      "홍채 위치 기반 추정 방향 · 원은 응시 대상이 아닙니다. 측정이 어렵거나 중앙에 가까우면 숨깁니다.",
                      "Estimated iris direction only. Hidden near center or when unreliable. The circle does not identify a target.",
                    )
              }
              onClick={() => setGaze((v) => !v)}
            >
              ◎ {tr("시선 방향", "Gaze direction")}
            </button>
          )}
          {(session.ready || live) && (
            <button
              aria-pressed={neural}
              title={tr(
                "MobileGaze · 얼굴 전체로 시선을 추정합니다. CPU 사용량이 늘어납니다.",
                "MobileGaze · whole-face gaze model. Uses additional CPU.",
              )}
              onClick={() => {
                setGazeError(false);
                setCenter(null);
                recent.current = [];
                setCanCenter(false);
                setNeural(!neural);
                setGaze(true);
              }}
            >
              {gazeError
                ? tr("3D 로드 실패", "3D unavailable")
                : tr("3D 시선", "3D gaze")}
            </button>
          )}
          {inspect && showGaze && !!focus && (
            <button
              aria-pressed={center?.id === focus}
              disabled={center?.id !== focus && !canCenter}
              title={tr(
                "카메라를 바라보는 구간에서 누르세요. 방향선만 보정합니다.",
                "Click while looking at camera. Affects display only.",
              )}
              onClick={() => {
                if (center?.id === focus) {
                  setCenter(null);
                  return;
                }
                const samples = recent.current.filter((p) => p.id === focus);
                if (samples.length < 3) return;
                const v = [0, 1].map(
                  (i) =>
                    samples.map((p) => p.v[i]).sort((a, b) => a - b)[
                      Math.floor(samples.length / 2)
                    ],
                );
                setCenter({ id: focus, v });
              }}
            >
              {center?.id === focus
                ? tr("보정 해제", "Reset center")
                : tr("정면 보정", "Set center")}
            </button>
          )}
          {people.length > 1 && !focus && (
            <span>{tr("얼굴 선택", "Select face")}</span>
          )}
          {people.map((id) => (
            <button
              key={id}
              aria-pressed={id === focus}
              onClick={() => controls.current.choose(id)}
            >
              P{id}
            </button>
          ))}
          {!!focus && (
            <button onClick={() => controls.current.toggle()}>
              {zoom ? tr("전체", "Wide") : tr("확대", "Focus")}
            </button>
          )}
          {!live && session.ready && (
            <>
              {!!focus && state.current.latest && (
                <button onClick={() => capture("mouth", true)}>
                  {tr("+ 관찰 컷", "+ Cut")}
                </button>
              )}
              {!!cuts.length && (
                <button
                  onClick={() => {
                    video.current.pause();
                    view(cuts.at(-1).id);
                  }}
                >
                  CUTS · {cuts.length}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {visible && inspect && (session.ready || live) && (
        <Scope
          key={String(neural)}
          neural={neural}
          ref={scope}
          quote={quote}
          redraw={() => controls.current.redraw?.()}
          close={() => inspectMode(false)}
          seek={
            !live && session.ready
              ? (ms) => {
                  video.current.pause();
                  seek(ms);
                }
              : undefined
          }
        />
      )}
      {open && (
        <CutView
          {...{ cuts, open, view, session, video, rows }}
          restore={(cut: any) => {
            state.current.restore = cut;
          }}
        />
      )}
      <section className="face">
        <label>
          FACE TRACKING <small>{visible ? status : "OFF"}</small>
        </label>
        <div className="crops">
          {[eyes, mouth].map((ref, i) => (
            <canvas
              key={i}
              ref={ref}
              hidden={!visible}
              onClick={() => {
                if (frames.current.length) {
                  if (!live) video.current.pause();
                  show({ i, list: frames.current });
                }
              }}
            />
          ))}
        </div>
      </section>
      {compare && (
        <div className="shade" onClick={() => show(null)}>
          <article className="compare">
            {[compare.list[0], compare.list.at(-1)].map((f, i) => (
              <div key={i}>
                <img src={f.snaps[compare.i]} />
                {clock(f.t)}
              </div>
            ))}
          </article>
        </div>
      )}
    </>
  );
}
