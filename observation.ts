export function observe(
  data: any,
  f: any,
  width: number,
  height: number,
  track: number,
) {
  const base = { time: data.time, track };
  const reject = (quality: string) => ({ ...base, quality });
  if (data.low) return reject("dark");
  if (data.shift) return reject("motion");
  if (!f) return reject(data.faces.length ? "multiple" : "noFace");
  if (f.boxOnly) return reject("box");
  const [a, b, , , u, v, n] = f.pts,
    dx = (b[0] - a[0]) * width,
    dy = (b[1] - a[1]) * height;
  const distance = Math.hypot(dx, dy);
  if (distance < 26) return reject("small");
  const dot =
    ((n[0] - a[0]) * width * dx + (n[1] - a[1]) * height * dy) / distance ** 2;
  if (
    dot < 0.13 ||
    dot > 0.87 ||
    distance / (width * (f.box[2] - f.box[0])) < 0.28
  )
    return reject("side");
  const vertical = ([x, y]: number[]) =>
    (100 * ((y - a[1]) * height * dx - (x - a[0]) * width * dy)) /
    distance ** 2;
  const round = (v: number) => Math.round(v * 10) / 10;
  const mouth = round(Math.abs(vertical(u) - vertical(v))),
    brow = round(-(vertical(f.brows[0][2]) + vertical(f.brows[1][2])) / 2);
  if (mouth > 200 || Math.abs(brow) > 200) return reject("side");
  return {
    ...base,
    quality: "usable",
    tilt: round((Math.atan2(dy, dx) * 180) / Math.PI),
    mouth,
    brow,
    hand:
      data.hands && data.faces.length === 1
        ? data.lines.some((l: any) => l.length === 5)
        : undefined,
  };
}
