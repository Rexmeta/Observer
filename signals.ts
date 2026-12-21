import type { Detail } from "./observation";
// The time base is the source video or audio clock, never the UI refresh rate.
export type Signal = {
  time: number;
  track: number;
  kind:
    | "irisX"
    | "irisY"
    | "eyeDip"
    | "yaw"
    | "headPitch"
    | "eyeGap"
    | "browGap"
    | "lipGap"
    | "tilt"
    | "brow"
    | "mouth"
    | "brief"
    | "shoulder"
    | "pitch"
    | "level"
    | "pause";
  value: number;
  base: number;
  duration?: number;
};
type Point = {
  time: number;
  track: number;
  quality: string;
  detail?: Detail;
  irisX?: number;
  irisY?: number;
  eyeGap?: number;
  browGap?: number;
  lipGap?: number;
  yaw?: number;
  headPitch?: number;
  tilt?: number;
  brow?: number;
  mouth?: number;
  shoulder?: number;
};
const median = (v: number[]) => {
  const a = v.slice().sort((x, y) => x - y),
    n = a.length;
  return n ? (a[Math.floor(n / 2)] + a[Math.floor((n - 1) / 2)]) / 2 : NaN;
};
const round = (n: number) => Math.round(n * 10) / 10;
export class Monitor {
  samples: Point[] = [];
  log: Signal[] = [];
  pending: Signal[] = [];
  candidate?: { time: number; base: number; peak: number; count: number };
  private eyeDip?: {
    time: number;
    left: number;
    right: number;
    min: number;
    count: number;
  };
  private eyes(p: Point, history: Point[], last?: Point) {
    const l = p.detail?.eyeL,
      r = p.detail?.eyeR;
    if (l == null || r == null || !last || p.time - last.time > 100) {
      this.eyeDip = undefined;
      return;
    }
    const pending = this.eyeDip;
    if (pending) {
      const duration = p.time - pending.time;
      if (duration > 500) {
        this.eyeDip = undefined;
        return;
      }
      if (l >= pending.left * 0.8 && r >= pending.right * 0.8) {
        if (duration >= 60 && pending.count >= 2)
          this.add({
            kind: "eyeDip",
            track: p.track,
            time: pending.time,
            duration,
            base: round((pending.left + pending.right) / 2),
            value: round(pending.min),
          });
        this.eyeDip = undefined;
      } else if (l <= pending.left * 0.55 && r <= pending.right * 0.55) {
        pending.min = Math.min(pending.min, (l + r) / 2);
        pending.count++;
      }
      return;
    }
    const valid = history.filter(
      (x) => x.detail?.eyeL != null && x.detail?.eyeR != null,
    );
    if (valid.length < 5 || p.time - valid[0].time < 800) return;
    const left = median(valid.map((x) => x.detail!.eyeL!)),
      right = median(valid.map((x) => x.detail!.eyeR!));
    if (
      left >= 12 &&
      right >= 12 &&
      l <= left * 0.55 &&
      r <= right * 0.55 &&
      (last.detail?.eyeL ?? 0) >= left * 0.8 &&
      (last.detail?.eyeR ?? 0) >= right * 0.8
    )
      this.eyeDip = { time: p.time, left, right, min: (l + r) / 2, count: 1 };
  }
  audioEnd = -1;
  last?: Point;
  constructor(saved: Signal[] = []) {
    this.log = saved;
  }
  add(s: Signal) {
    if (
      this.log.some(
        (p) =>
          p.kind === s.kind &&
          p.track === s.track &&
          Math.abs(s.time - p.time) <
            (s.kind === "eyeDip" ? 150 : s.kind === "brief" ? 600 : 2400),
      )
    )
      return;
    this.log = [s, ...this.log].sort((a, b) => b.time - a.time).slice(0, 300);
    this.pending.push(s);
  }
  reset() {
    this.eyeDip = undefined;
    this.samples = [];
    this.candidate = undefined;
    this.last = undefined;
  }
  frame(p: Point) {
    const prev = this.last;
    if (
      !prev ||
      prev.track !== p.track ||
      p.quality !== "usable" ||
      p.time < prev.time ||
      p.time - prev.time > 450
    )
      this.reset();
    else if (prev.time === p.time) return;
    if (p.detail && p.quality === "usable") {
      const d = p.detail;
      const gap = (a?: number, b?: number) =>
        a == null || b == null ? undefined : round(a - b);
      p = {
        ...p,
        irisX: d.irisX,
        irisY: d.irisY,
        yaw: d.yaw,
        headPitch: d.pitch,
        eyeGap: gap(d.eyeL, d.eyeR),
        browGap: gap(d.browL, d.browR),
        lipGap: gap(d.cornerL, d.cornerR),
      };
    }
    this.last = p;
    if (p.quality !== "usable") return;
    this.samples = this.samples.filter((x) => p.time - x.time <= 2400);
    const history = this.samples.filter((x) => p.time - x.time >= 250);
    const last = this.samples.at(-1);
    this.eyes(p, history, last);
    this.samples.push(p);
    if (!last || p.time - last.time > 100) this.candidate = undefined;
    if (history.length < 5 || p.time - history[0].time < 800) return;
    for (const [kind, limit] of [
      ["tilt", 7],
      ["brow", 5],
      ["mouth", 10],
      ["shoulder", 10],
      ["irisX", 8],
      ["irisY", 6],
      ["yaw", 12],
      ["headPitch", 10],
      ["eyeGap", 10],
      ["browGap", 5],
      ["lipGap", 5],
    ] as const) {
      const values = history.flatMap((x) =>
        x[kind] === undefined ? [] : [x[kind]!],
      );
      if (values.length < 4 || p[kind] === undefined) continue;
      const base = median(values),
        value = p[kind]!,
        diff = value - base;
      if (kind === "brow" && last && p.time - last.time <= 100) {
        const c = this.candidate;
        if (c) {
          const duration = p.time - c.time;
          if (duration > 500) this.candidate = undefined;
          else if (Math.abs(value - c.base) <= 2) {
            if (c.count >= 2 && duration >= 60)
              this.add({
                kind: "brief",
                time: c.time,
                track: p.track,
                value: c.peak,
                base: round(c.base),
                duration,
              });
            this.candidate = undefined;
          } else if (
            (value - c.base) * (c.peak - c.base) > 0 &&
            Math.abs(value - c.base) >= limit
          ) {
            c.count++;
            if (Math.abs(value - c.base) > Math.abs(c.peak - c.base))
              c.peak = value;
          }
        } else if (Math.abs(diff) >= limit && Math.abs(last.brow! - base) <= 2)
          this.candidate = { time: p.time, base, peak: value, count: 1 };
      }
      const previous = last;
      if (
        previous &&
        p.time - previous.time <= 350 &&
        Math.abs(diff) >= limit &&
        (previous[kind]! - base) * Math.sign(diff) >= limit
      ) {
        this.add({
          kind,
          time: p.time,
          track: p.track,
          value,
          base: round(base),
        });
      }
    }
  }
  audio(rows: any[], end: number, offset: number) {
    const time = end * 20 + offset;
    if (end < 10 || time === this.audioEnd) return;
    this.audioEnd = time;
    const now = rows.slice(end - 10, end);
    const voiced = (x: any[]) => x[2] && x[1] && !x[3] && x[0] > -60;
    const prior = rows.slice(Math.max(0, end - 160), end - 10).filter(voiced);
    if (prior.length < 30) return;
    const active = now.filter(voiced);
    if (active.length >= 6) {
      for (const [kind, i] of [
        ["pitch", 1],
        ["level", 0],
      ] as const) {
        const base = median(prior.map((r) => r[i])),
          value = median(active.map((r) => r[i]));
        if (
          kind === "pitch"
            ? Math.abs(Math.log2(value / base)) >= Math.log2(1.35)
            : Math.abs(value - base) >= 9
        )
          this.add({
            time: time - 200,
            kind,
            track: 0,
            value: round(value),
            base: round(base),
          });
      }
    }
    if (
      end >= 50 &&
      rows.slice(end - 50, end).every((r) => !r[2]) &&
      rows.slice(Math.max(0, end - 60), end - 50).some(voiced)
    )
      this.add({
        time: time - 1000,
        kind: "pause",
        track: 0,
        value: 1000,
        base: 0,
      });
  }
}
