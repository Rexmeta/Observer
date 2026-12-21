import { estimate } from "./mobileGaze";
import { recover } from "./detector";
import {
  FilesetResolver,
  FaceLandmarker,
  HandLandmarker,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";
let face: FaceLandmarker, pose: PoseLandmarker, hand: HandLandmarker;
const opts = (name: string) => ({
  baseOptions: { modelAssetPath: "/" + name + ".task" },
});
const xy = (p: any) => [p.x, p.y];
// Use a small border strip so movement of a central face contributes less.
let prev: Uint8ClampedArray | undefined,
  prevTime = -1,
  prevGeneration = -1;
function motion(bitmap: ImageBitmap, time: number, generation: number) {
  const ctx = new OffscreenCanvas(48, 32).getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, 48, 32);
  const img = ctx.getImageData(0, 0, 48, 32).data;
  let significant = false;
  if (
    prev &&
    generation === prevGeneration &&
    time > prevTime &&
    time - prevTime < 250
  ) {
    let base = 0,
      min = Infinity;
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = -2; dy <= 2; dy++) {
        let cost = 0;
        for (let y = 2; y < 30; y++)
          for (let x = 2; x < 46; x++) {
            if (x > 8 && x < 39 && y > 6 && y < 25) continue;
            cost += Math.abs(
              img[(48 * y + x) * 4 + 1] -
                prev[(48 * (y + dy) + x + dx) * 4 + 1],
            );
          }
        if (!dx && !dy) base = cost;
        min = Math.min(min, cost);
      }
    significant = base > 9000 && min < base * 0.5;
  }
  prev = img;
  prevTime = time;
  prevGeneration = generation;
  return significant;
}
self.onmessage = async ({
  data: { bitmap, time, body, hands, generation, neural, target, verify },
}) => {
  try {
    const files = await FilesetResolver.forVisionTasks("/wasm", true);
    face ??= await FaceLandmarker.createFromOptions(files, {
      ...opts("face_landmarker"),
      numFaces: 5,
      outputFacialTransformationMatrixes: true,
    });
    const scan = (input: ImageBitmap | OffscreenCanvas) => {
      const out = face.detect(input);
      return out.faceLandmarks.map((points, i) => {
        const m = out.facialTransformationMatrixes[i]?.data;
        const degrees = (r: number) => Math.round((r * 1800) / Math.PI) / 10;
        const pose =
          m?.length === 16
            ? [
                degrees(Math.atan2(-m[2], Math.hypot(m[0], m[1]))),
                degrees(Math.atan2(m[6], m[10])),
                degrees(Math.atan2(m[1], m[0])),
              ]
            : undefined;
        const xs = points.map((p) => p.x),
          ys = points.map((p) => p.y);
        return {
          box: [
            Math.min(...xs),
            Math.min(...ys),
            Math.max(...xs),
            Math.max(...ys),
          ],
          pose,
          eyes: [
            [33, 160, 158, 133, 153, 144],
            [362, 385, 387, 263, 373, 380],
          ].map((row) => row.map((j) => xy(points[j]))),
          lips: [
            61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314,
            17, 84, 181, 91, 146,
          ].map((i) => xy(points[i])),
          brows: [
            [70, 63, 105, 66, 107],
            [336, 296, 334, 293, 300],
          ].map((row) => row.map((i) => xy(points[i]))),
          pts: [468, 473, 61, 291, 13, 14, 1].map((i) => xy(points[i])),
        };
      });
    };
    const faces: any[] = scan(bitmap);
    let degraded = false;
    try {
      await recover(bitmap, faces, time, generation, scan);
    } catch (e) {
      degraded = true;
      console.warn(String(e));
    }
    let lines: any[] = [];
    let shoulder: number | undefined;
    if (body) {
      try {
        pose ??= await PoseLandmarker.createFromOptions(
          { ...files, wasmLoaderPath: files.wasmLoaderPath + "?pose" },
          opts("pose_landmarker_lite"),
        );
        for (const p of pose.detect(bitmap).landmarks) {
          if (
            [p[11], p[12]].some(
              (pt) =>
                pt.visibility < 0.7 ||
                pt.x < 0 ||
                pt.x > 1 ||
                pt.y < 0 ||
                pt.y > 1,
            )
          )
            continue;
          lines.push([15, 13, 11, 12, 14, 16].map((i) => xy(p[i])));
          if (faces.length !== 1) continue;
          const [x, y, r, b] = faces[0].box;
          if (p[0].x < x || p[0].x > r || p[0].y < y || p[0].y > b) continue;
          const dx = (p[11].x - p[12].x) * bitmap.width,
            dy = (p[11].y - p[12].y) * bitmap.height;
          if (Math.abs(dx) > 50)
            shoulder = Math.round((Math.atan(dy / dx) * 1800) / Math.PI) / 10;
        }
      } catch {
        degraded = true;
      }
    }
    if (hands) {
      hand ??= await HandLandmarker.createFromOptions(
        { ...files, wasmLoaderPath: files.wasmLoaderPath + "?hands" },
        {
          ...opts("hand_landmarker"),
          numHands: 2,
        },
      );
      for (const p of hand.detect(bitmap).landmarks)
        for (let i = 1; i <= 17; i += 4)
          lines.push([0, i, i + 1, i + 2, i + 3].map((j) => xy(p[j])));
    }
    const ctx = new OffscreenCanvas(16, 16).getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0, 16, 16);
    const low =
      ctx
        .getImageData(0, 0, 16, 16)
        .data.reduce((s, v, i) => s + (i % 4 === 3 ? 0 : v), 0) <
      30 * 768;
    let gazeError = false;
    if (neural && !low) {
      const candidates = faces.filter(
        (f) =>
          !f.boxOnly &&
          (!target ||
            (Math.abs(f.box[0] + f.box[2] - target[0] - target[2]) <
              target[2] - target[0] &&
              Math.abs(f.box[1] + f.box[3] - target[1] - target[3]) <
                target[3] - target[1])),
      );
      if (candidates.length === 1 && (faces.length === 1 || target)) {
        try {
          candidates[0].gaze = await estimate(bitmap, candidates[0], verify);
        } catch (e) {
          gazeError = true;
          console.warn(String(e));
        }
      }
    }
    (self as any).postMessage(
      {
        time,
        faces,
        degraded,
        version: 5,
        neural: !!neural,
        gazeError,
        shoulder,
        lines,
        generation,
        low,
        shift: motion(bitmap, time, generation),
        body,
        hands,
        bitmap,
      },
      [bitmap],
    );
  } catch (e) {
    self.postMessage({ error: String(e), generation });
  } finally {
    bitmap.close();
  }
};
