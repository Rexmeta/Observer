// Image order before display mirroring.
type P = number[];
export type Detail = {
  gazeYaw?: number;
  gazePitch?: number;
  lipOpen?: number;
  irisX?: number;
  irisY?: number;
  yaw?: number;
  pitch?: number;
  roll?: number;
  eyeL?: number;
  eyeR?: number;
  browL?: number;
  browR?: number;
  cornerL?: number;
  cornerR?: number;
  handOverlap?: boolean;
};
export function observe(
  data: any,
  f: any,
  width: number,
  height: number,
  track: number,
) {
  const base: { time: number; track: number; detail?: Detail } = {
    time: data.time,
    track,
  };
  const reject = (quality: string) => ({ ...base, quality });
  if (data.low) return reject("dark");
  if (data.shift) return reject("motion");
  if (!f) return reject(data.faces.length ? "multiple" : "noFace");
  if (f.boxOnly) return reject("box");
  const [a, b, l, r, u, v, n] = f.pts;
  const dx = (b[0] - a[0]) * width,
    dy = (b[1] - a[1]) * height;
  const distance = Math.hypot(dx, dy);
  if (!(distance >= 16)) return reject("small");
  const length = (p: P, q: P) =>
    Math.hypot((p[0] - q[0]) * width, (p[1] - q[1]) * height);
  const inside = (p: P) => p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1;
  const round = (x: number) => Math.round(x * 10) / 10;
  const vertical = ([x, y]: P) =>
    (100 * ((y - a[1]) * height * dx - (x - a[0]) * width * dy)) /
    distance ** 2;
  const dot =
    ((n[0] - a[0]) * width * dx + (n[1] - a[1]) * height * dy) / distance ** 2;
  const detail: Detail = {};
  const fingers: P[][] = data.hands
    ? data.lines.filter((line: P[]) => line.length === 5)
    : [];
  // Screen-space proximity, not evidence of contact.
  const blocked = (points: P[]) =>
    fingers.some((path) =>
      path.some((p, i) => {
        const q = path[i ? i - 1 : 0],
          x = (q[0] - p[0]) * width,
          y = (q[1] - p[1]) * height;
        return points.some((z) => {
          const h = (z[0] - p[0]) * width,
            k = (z[1] - p[1]) * height;
          const t = Math.min(
            1,
            Math.max(0, (h * x + k * y) / (x * x + y * y || 1)),
          );
          return Math.hypot(h - x * t, k - y * t) < distance * 0.18;
        });
      }),
    );
  const hand = blocked([
    a,
    b,
    n,
    l,
    r,
    u,
    v,
    ...f.brows.flat(),
    ...(f.eyes?.flat() || []),
  ]);
  if (hand) detail.handOverlap = true;
  if (
    !hand &&
    f.pose?.length === 3 &&
    f.pose.every((x: number) => Number.isFinite(x) && Math.abs(x) <= 180) &&
    inside(n)
  ) {
    [detail.yaw, detail.pitch, detail.roll] = f.pose;
  }
  base.detail = detail;
  const yaw = Math.abs(detail.yaw ?? 0),
    pitch = Math.abs(detail.pitch ?? 0);
  const small = distance < 26;
  const side =
    dot < 0.13 ||
    dot > 0.87 ||
    distance / (width * (f.box[2] - f.box[0])) < 0.28 ||
    yaw > 35 ||
    pitch > 30;
  const limited = side || small;
  if (yaw > 70 || pitch > 55) return reject("side");
  // At large yaw the far eye can be hallucinated by the mesh.
  const hidden = (i: number) => yaw > 35 && i === (detail.yaw! > 0 ? 1 : 0);
  for (const i of [0, 1]) {
    const eye: P[] = f.eyes?.[i];
    if (hidden(i) || !eye || !eye.every(inside) || blocked(eye)) continue;
    const span = length(eye[0], eye[3]);
    if (
      span < 14 ||
      span < distance * 0.29 ||
      span > distance * (side ? 1.15 : 0.82)
    )
      continue;
    const ear = (length(eye[1], eye[5]) + length(eye[2], eye[4])) / (2 * span);
    if (ear <= 0.7) detail[i ? "eyeR" : "eyeL"] = round(100 * ear);
  }
  if (!hand && detail.yaw != null && detail.pitch != null) {
    const [gx, gy] = f.gaze ?? [];
    if (
      Math.max(detail.eyeL ?? 0, detail.eyeR ?? 0) >= 13 &&
      Math.abs(gx) <= 85 &&
      Math.abs(gy) <= 70
    ) {
      detail.gazeYaw = gx;
      detail.gazePitch = gy;
    }
    Object.assign(detail, irisOffset(f, detail, width, height));
  }
  // Keep separate, per-part references, never use them in frontal event baselines.
  if (limited) {
    const ref = distance / Math.max(0.55, Math.cos((yaw * Math.PI) / 180));
    const scale = distance / ref;
    for (const i of [0, 1]) {
      const eye = i ? detail.eyeR : detail.eyeL,
        row = f.brows[i];
      if (eye == null || !row.every(inside) || blocked(row)) continue;
      const value = round(-vertical(row[2]) * scale);
      if (Math.abs(value) <= 200) detail[i ? "browR" : "browL"] = value;
    }
    if (
      [l, r, u, v].every(inside) &&
      !blocked([l, r, u, v]) &&
      length(l, r) >= 14
    ) {
      const opening = round(Math.abs(vertical(u) - vertical(v)) * scale);
      if (opening <= 150) detail.lipOpen = opening;
    }
    return reject(small ? "small" : "side");
  }
  if (!inside(a) || !inside(b) || blocked([a, b])) return reject("partial");
  const browHeights = f.brows.map((row: P[]) => -vertical(row[2]));
  for (const i of [0, 1]) {
    const row = f.brows[i];
    if (row.every(inside) && !blocked(row) && Math.abs(browHeights[i]) <= 200)
      detail[i ? "browR" : "browL"] = round(browHeights[i]);
  }
  const center = (vertical(u) + vertical(v)) / 2;
  if (
    [l, r, u, v].every(inside) &&
    !blocked([l, r, u, v]) &&
    length(l, r) >= 14
  ) {
    const left = center - vertical(l),
      right = center - vertical(r);
    if (Math.max(Math.abs(left), Math.abs(right)) <= 200) {
      detail.cornerL = round(left);
      detail.cornerR = round(right);
    }
  }
  if (
    hand ||
    detail.browL == null ||
    detail.browR == null ||
    detail.cornerL == null
  )
    return reject("partial");

  const mouth = round(Math.abs(vertical(u) - vertical(v))),
    brow = round((browHeights[0] + browHeights[1]) / 2);
  if (mouth > 200) return reject("side");
  return {
    ...base,
    quality: "usable",
    tilt: round((Math.atan2(dy, dx) * 180) / Math.PI),
    mouth,
    brow,
    hand:
      data.hands && data.faces.length === 1 ? fingers.length > 0 : undefined,
  };
}

// Iris displacement in the eye's local coordinate system, not a gaze target.
// Divide both components by eye width so lid movement cannot collapse the scale.
export function irisOffset(f: any, d: Detail, width: number, height: number) {
  if (
    d.handOverlap ||
    d.yaw == null ||
    Math.abs(d.yaw) > 55 ||
    d.pitch == null ||
    Math.abs(d.pitch) > 42
  )
    return;
  const turned = Math.abs(d.yaw) > 20;
  const offsets: number[][] = [];
  for (let i = 0; i < 2; i++) {
    if ((i ? (d.eyeR ?? 0) : (d.eyeL ?? 0)) < 15) continue;
    const eye = f.eyes[i],
      center = f.pts[i];
    const dx = (eye[3][0] - eye[0][0]) * width,
      dy = (eye[3][1] - eye[0][1]) * height;
    const norm = dx * dx + dy * dy;
    if (norm < 400 || dx <= 0) continue;
    const project = (p: P) => {
      const x = (p[0] - eye[0][0]) * width,
        y = (p[1] - eye[0][1]) * height;
      return [
        (100 * (x * dx + y * dy)) / norm,
        (100 * (y * dx - x * dy)) / norm,
      ];
    };
    const [x, y] = project(center);
    const top = (project(eye[1])[1] + project(eye[2])[1]) / 2,
      bottom = (project(eye[4])[1] + project(eye[5])[1]) / 2;
    if (x < 15 || x > 85 || y < top || y > bottom || bottom - top < 13)
      continue;
    offsets.push([x - 50, y - (top + bottom) / 2]);
  }
  if (!offsets.length) return;
  if (offsets.length === 1) {
    if (!turned) return;
    return {
      irisX: Math.round(offsets[0][0] * 10) / 10,
      irisY: Math.round(offsets[0][1] * 10) / 10,
    };
  }
  if (
    offsets.some(
      (_, i) => Math.abs(offsets[0][i] - offsets[1][i]) > (i === 0 ? 13 : 9),
    )
  )
    return;
  const avg = (i: number) =>
    Math.round((offsets[0][i] + offsets[1][i]) * 5) / 10;
  return { irisX: avg(0), irisY: avg(1) };
}

// A short trailing VAD window. Missing or clipped audio stays unknown.
export function voiceAt(rows: any[], index: number) {
  if (index < 4 || index >= rows.length) return;
  const window = rows.slice(index - 4, index + 1);
  if (window.some((r) => !r || r[3] || typeof r[2] !== "boolean")) return;
  return window.filter((r) => r[2]).length >= 3;
}

// audioEnd is the exclusive end of the most recent 200 ms worklet batch.
export function liveSound(rows: any[], audioEnd: number, time: number) {
  const i = rows.length - 1 + Math.ceil((time - audioEnd) / 20);
  return { db: rows[i]?.[0], voice: voiceAt(rows, i) };
}
