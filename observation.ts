// Image order before display mirroring.
type P = number[];
export type Detail = {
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
  if (distance < 26) return reject("small");
  const side =
    dot < 0.13 ||
    dot > 0.87 ||
    distance / (width * (f.box[2] - f.box[0])) < 0.28 ||
    Math.abs(detail.yaw ?? 0) > 40;
  for (const i of [0, 1]) {
    const eye: P[] = f.eyes?.[i];
    if (!eye || !eye.every(inside) || blocked(eye)) continue;
    const span = length(eye[0], eye[3]);
    if (span < 14 || span < distance * 0.29 || span > distance * 0.82) continue;
    const ear = (length(eye[1], eye[5]) + length(eye[2], eye[4])) / (2 * span);
    if (ear <= 0.7) detail[i ? "eyeR" : "eyeL"] = round(100 * ear);
  }
  if (side) return reject("side");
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
