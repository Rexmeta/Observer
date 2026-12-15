import * as ort from "onnxruntime-web/wasm";
let model: Promise<ort.InferenceSession> | undefined;
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL("/wasm/", self.location.href).href;
type Box = number[];
function overlap(a: Box, b: Box) {
  const intersection =
    Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
    Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const area = (p: Box) => (p[2] - p[0]) * (p[3] - p[1]);
  return intersection / Math.min(area(a), area(b)) > 0.48;
}
async function detect(img: ImageBitmap) {
  const session = await (model ??= ort.InferenceSession.create("/yunet.onnx", {
    executionProviders: ["wasm"],
  }));
  const size = 640,
    n = size * size,
    s = size / Math.max(img.width, img.height);
  const ctx = new OffscreenCanvas(size, size).getContext("2d")!;
  ctx.drawImage(img, 0, 0, img.width * s, img.height * s);
  const p = ctx.getImageData(0, 0, size, size).data,
    buf = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    buf[i] = p[i * 4 + 2];
    buf[n + i] = p[i * 4 + 1];
    buf[2 * n + i] = p[i * 4];
  }
  const out = await session.run({
    [session.inputNames[0]]: new ort.Tensor("float32", buf, [1, 3, size, size]),
  });
  const hits = [];
  for (const step of [8, 16, 32]) {
    const cols = size / step,
      cls = out["cls_" + step].data as Float32Array,
      obj = out["obj_" + step].data as Float32Array,
      boxes = out["bbox_" + step].data as Float32Array;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(Math.min(1, cls[i]) * Math.min(1, obj[i]));
      if (!(score >= 0.72)) continue;
      const cx = (((i % cols) + boxes[4 * i]) * step) / s,
        cy = ((Math.floor(i / cols) + boxes[4 * i + 1]) * step) / s;
      const w = (Math.exp(boxes[4 * i + 2]) * step) / s,
        h = (Math.exp(boxes[4 * i + 3]) * step) / s;
      if (cx > img.width || cy > img.height || w < 14) continue;
      hits.push({
        score,
        cx,
        cy,
        w,
        h,
        box: [
          (cx - w / 2) / img.width,
          (cy - h / 2) / img.height,
          (cx + w / 2) / img.width,
          (cy + h / 2) / img.height,
        ],
      });
    }
  }
  return hits.sort((a, b) => b.score - a.score);
}
let lastScan = -Infinity,
  regions: any[] = [],
  generation = -1;
export async function recover(
  img: ImageBitmap,
  faces: any[],
  time: number,
  gen: number,
  scan: (img: OffscreenCanvas) => any[],
) {
  if (gen !== generation || time < lastScan) {
    regions = [];
    generation = gen;
    lastScan = -Infinity;
  }
  if (time - lastScan >= (regions.length || !faces.length ? 0 : 700)) {
    const hits = await detect(img);
    regions = [];
    for (const hit of hits) {
      if (
        !regions.some((p) => overlap(p.box, hit.box)) &&
        !faces.some((p) => overlap(p.box, hit.box))
      )
        regions.push(hit);
      if (regions.length >= 5) break;
    }
    lastScan = time;
  }
  for (const r of regions) {
    if (faces.length >= 5 || faces.some((p) => overlap(p.box, r.box))) continue;
    const side = Math.max(r.w, r.h) * 2.05,
      x = r.cx - side / 2,
      y = r.cy - side / 2;
    const crop = new OffscreenCanvas(256, 256);
    crop.getContext("2d")!.drawImage(img, x, y, side, side, 0, 0, 256, 256);
    const result = scan(crop);
    let success = false;
    for (const f of result) {
      const map = ([u, v]: number[]) => [
        (x + u * side) / img.width,
        (y + v * side) / img.height,
      ];
      const box = [...map(f.box), ...map(f.box.slice(2))];
      if (!overlap(box, r.box) || faces.some((p) => overlap(p.box, box)))
        continue;
      faces.push({
        box,
        pts: f.pts.map(map),
        brows: f.brows.map((b: any) => b.map(map)),
        lips: f.lips.map(map),
        source: "crop",
      });
      success = true;
      break;
    }
    if (!success && lastScan === time)
      faces.push({ box: r.box, boxOnly: true, source: "yunet" });
  }
}
