import React, { useEffect, useRef, useState } from "react";
import { api, tr, clock } from "./shared";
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
  at,
  session,
  mirror,
  body,
  hands,
  live,
  onFlag,
  visible,
}: any) {
  const overlay = useRef<HTMLCanvasElement>(null),
    eyes = useRef<HTMLCanvasElement>(null),
    mouth = useRef<HTMLCanvasElement>(null);
  const [status, set] = useState("…"),
    [compare, show] = useState<any>(null);
  const cache = useRef<any>(session.tracking || {}),
    choice = useRef<any>(null),
    frames = useRef<any[]>([]);
  const time = useRef(at);
  time.current = at;
  useEffect(() => {
    const v = video.current as HTMLVideoElement;
    if (!v || !visible) return;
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
    function draw(t: number, data: any, source: CanvasImageSource = v) {
      if (dead || Math.abs(t - current) > 180) return;
      clear();
      const { w, h, c } = setup(main),
        W = v.videoWidth,
        H = v.videoHeight,
        s = Math.min(w / W, h / H),
        x = (w - W * s) / 2,
        y = (h - H * s) / 2;
      const point = ([a, b]: P) => [
        x + (mirror ? 1 - a : a) * W * s,
        y + b * H * s,
      ];
      const rect = ([a, b, r, d]: P) => [
        ...point([mirror ? r : a, b]),
        ...point([mirror ? a : r, d]),
      ];
      const faces = data.faces;
      if (data.low) onFlag("low light");
      if (data.shift) onFlag("possible camera motion");
      for (const path of data.lines) line(c, mint, ...path.map(point));
      candidates = faces.map((f: any) => ({ ...f, screen: rect(f.box) }));
      let f: any;
      if (choice.current != null) {
        f = faces[choice.current];
        choice.current = null;
        locked = false;
        last = null;
      } else if (last) {
        const distance = (p: any) =>
          Math.hypot(
            p.pts[6][0] - last.pts[6][0],
            p.pts[6][1] - last.pts[6][1],
          );
        const matches = faces.filter(
          (p: any) => distance(p) < (last.box[2] - last.box[0]) * 0.38,
        );
        if (matches.length === 1) f = matches[0];
        else locked = true;
      } else if (!locked && faces.length === 1) f = faces[0];
      else if (faces.length > 1) locked = true;
      if (!f) {
        last = null;
        lastShown = -1;
        frames.current = [];
        for (const { screen } of candidates) corners(c, screen, mint, 14);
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
      last = f;
      lastShown = t;
      const box = rect(f.box),
        [a, b, l, r, u, d] = f.pts.map(point);
      corners(c, box, lime, Math.min(28, (box[2] - box[0]) * 0.13));
      line(c, mint, a, b);
      dot(c, a);
      dot(c, b);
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
      label(a[0] > b[0] === w - box[2] > box[0] ? a : b, mint, deg, -37);
      label(m, peach, "MOUTH", 34);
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
      if (lastShown >= 0 && Math.abs(t - lastShown) > 200) {
        clear();
        lastShown = -1;
      }
      const found = cache.current[t];
      if (found && found.body === body && found.hands === hands) {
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
            { bitmap, time: t, generation: gen, body, hands },
            [bitmap],
          );
      } catch {
        busy = false;
      }
    }
    function loop(_: number, meta: VideoFrameCallbackMetadata) {
      if (dead) return;
      tick(live ? time.current : Math.round(meta.mediaTime * 1000));
      raf = v.requestVideoFrameCallback(loop);
    }
    function reset() {
      generation++;
      clear();
      if (last && candidates.length > 1) locked = true;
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
        choice.current = j;
        tick(current);
      }
    }
    const resize = new ResizeObserver(() => tick(current));
    resize.observe(main);
    main.addEventListener("click", click);
    v.addEventListener("seeking", reset);
    v.addEventListener("loadeddata", redraw);
    v.addEventListener("seeked", redraw);
    raf = v.requestVideoFrameCallback(loop);
    redraw();
    return () => {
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
  }, [mirror, body, hands, visible, session.ready]);
  return (
    <>
      <canvas className="overlay" ref={overlay} hidden={!visible} />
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
