// A screen-space direction glyph. Its length is illustrative, never a distance.
type Point = number[];
export function gazeRay(
  a: Point,
  b: Point,
  x: number,
  y: number,
  mirror: boolean,
  bounds: number[],
) {
  const [left, top, right, bottom] = bounds;
  const mx = (a[0] + b[0]) / 2,
    my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    span = Math.hypot(dx, dy);
  const mag = Math.hypot(x, y);
  if (!Number.isFinite(span + mag) || span < 6 || mag < 1.8) return;
  // The image-right basis follows the eye line. Reflection reverses handedness.
  const sign = mirror ? -1 : 1;
  const ux = (x * dx - y * dy * sign) / (span * mag),
    uy = (x * dy + y * dx * sign) / (span * mag);
  const size = Math.min(right - left, bottom - top);
  const radius = Math.min(15, Math.max(8, size * 0.022));
  const pad = radius + 7;
  if ([a, b].some(([u, v]) => u < left || u > right || v < top || v > bottom))
    return;
  const limit = (start: number, dir: number, min: number, max: number) =>
    Math.abs(dir) < 1e-6
      ? Infinity
      : ((dir > 0 ? max - pad : min + pad) - start) / dir;
  const length = Math.min(
    limit(mx, ux, left, right),
    limit(my, uy, top, bottom),
    size * Math.min(0.42, 0.19 + mag * 0.022) + span * 0.33,
  );
  if (length < Math.max(4 * radius, span * 0.5 + pad)) return;
  const at = (fraction: number) => [
    mx + ux * length * fraction,
    my + uy * length * fraction,
  ];
  return { at, ux, uy, radius };
}

export function paintGaze(
  c: CanvasRenderingContext2D,
  a: Point,
  b: Point,
  ray: NonNullable<ReturnType<typeof gazeRay>>,
) {
  const { at, ux, uy, radius: r } = ray;
  const join = at(0.44),
    end = at(1);
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  const stroke = (path: Path2D, color: string, width: number) => {
    c.strokeStyle = "#021113bb";
    c.lineWidth = width + 2.7;
    c.stroke(path);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke(path);
  };
  const arms = new Path2D();
  arms.moveTo(a[0], a[1]);
  arms.lineTo(join[0], join[1]);
  arms.lineTo(b[0], b[1]);
  stroke(arms, "#ffffff", 1.65);
  const stem = new Path2D();
  stem.moveTo(join[0], join[1]);
  stem.lineTo(end[0] - ux * r, end[1] - uy * r);
  for (const k of [0.56, 0.72]) {
    const [x, y] = at(k);
    stem.moveTo(x - uy * 5, y + ux * 5);
    stem.lineTo(x + uy * 5, y - ux * 5);
  }
  stroke(stem, "#ffffff", 2);
  const ring = new Path2D();
  ring.arc(end[0], end[1], r, 0, 2 * Math.PI);
  for (let i = 0; i < 4; i++) {
    const angle = Math.PI * (0.25 + i * 0.5),
      u = Math.cos(angle),
      v = Math.sin(angle);
    ring.moveTo(end[0] + u * (r - 3), end[1] + v * (r - 3));
    ring.lineTo(end[0] + u * (r + 4), end[1] + v * (r + 4));
  }
  stroke(ring, "#ceff78", 2.2);
  for (const p of [a, b, end]) {
    c.beginPath();
    c.arc(p[0], p[1], p === end ? 3.8 : 3, 0, Math.PI * 2);
    c.lineWidth = 2.6;
    c.strokeStyle = "#021113";
    c.stroke();
    c.fillStyle = p === end ? "#ceff78" : "white";
    c.fill();
  }
  c.restore();
}
