import { mirrorConsensus } from "./gaze";
// MobileGaze MobileOne-S0, reference preprocessing and 90-bin Gaze360 decoder.
// https://github.com/yakhyo/gaze-estimation (MIT, docs/MobileGaze-LICENSE.txt)
import * as ort from "onnxruntime-web/wasm";
let model: Promise<ort.InferenceSession> | undefined;
const size = 448,
  area = size * size;
let ctx: OffscreenCanvasRenderingContext2D | undefined;
let pixels: Float32Array | undefined;
function decode(out: ort.Tensor) {
  const values = out.data as Float32Array;
  if (values.length !== 90) throw Error("Unexpected gaze output");
  const max = Math.max(...values);
  let total = 0,
    sum = 0;
  for (let i = 0; i < 90; i++) {
    const p = Math.exp(values[i] - max),
      v = 180 - i * 4;
    total += p;
    sum += v * p;
  }
  const mean = sum / total;
  return Math.round(mean * 10) / 10;
}
export async function estimate(img: ImageBitmap, face: any, verify = false) {
  const [x, y, r, b] = face.box;
  const w = (r - x) * img.width,
    h = (b - y) * img.height;
  if (Math.min(w, h) < 60 || x < 0 || y < 0 || r > 1 || b > 1) return;
  const session = await (model ??= ort.InferenceSession.create(
    "/mobileone_s0_gaze.onnx",
    { executionProviders: ["wasm"] },
  ));
  ctx ??= new OffscreenCanvas(size, size).getContext("2d", {
    willReadFrequently: true,
  })!;
  ctx.drawImage(img, x * img.width, y * img.height, w, h, 0, 0, size, size);
  const rgb = ctx.getImageData(0, 0, size, size).data;
  const buf = (pixels ??= new Float32Array(area * 3));
  for (let i = 0; i < area; i++) {
    buf[i] = (rgb[i * 4] / 255 - 0.485) / 0.229;
    buf[i + area] = (rgb[i * 4 + 1] / 255 - 0.456) / 0.224;
    buf[i + area * 2] = (rgb[i * 4 + 2] / 255 - 0.406) / 0.225;
  }
  async function run() {
    const out = await session.run({
      input: new ort.Tensor("float32", buf, [1, 3, size, size]),
    });
    const yaw = decode(out.yaw),
      pitch = decode(out.pitch);
    return [yaw, pitch];
  }
  const direct = await run();
  if (!verify) return direct;
  // Reuse the current crop to isolate model variation from detector variation.
  for (let start = 0; start < buf.length; start += size) {
    buf.subarray(start, start + size).reverse();
  }
  return mirrorConsensus(direct, await run()) ?? null;
}
