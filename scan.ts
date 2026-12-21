import { observe, voiceAt } from "./observation";

// Decode at fixed presentation times without moving the review playhead.
export async function scan(
  d: any,
  signal: AbortSignal,
  progress: (percent: number) => void,
  rows: any[] = [],
  neural = false,
) {
  const video = document.createElement("video");
  const worker = new Worker(new URL("./vision.ts", import.meta.url), {
    type: "module",
  });
  let gazeRejected = 0,
    degraded = false,
    track = 0,
    prev: number[] | undefined;
  const samples = [];
  function wait<T>(
    start: (done: (value: T) => void, fail: () => void) => void,
  ) {
    return new Promise<T>((resolve, reject) => {
      signal.throwIfAborted();
      const fail = () => {
        cleanup();
        reject(new Error("scan"));
      };
      const timer = setTimeout(fail, 45000);
      const cleanup = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", fail);
      };
      signal.addEventListener("abort", fail);
      start((value) => {
        cleanup();
        resolve(value);
      }, fail);
    });
  }
  try {
    await wait<void>((ok, fail) => {
      video.onloadeddata = () => ok();
      video.onerror = fail;
      video.src = "/ui/" + d.id + "/play";
      video.preload = "auto";
    });
    for (let time = 0; time < d.duration; time += 200) {
      signal.throwIfAborted();
      if (time)
        await wait<void>((ok, fail) => {
          video.onseeked = () => ok();
          video.onerror = fail;
          video.currentTime = Math.min(time / 1000, video.duration - 0.001);
        });
      const bitmap = await createImageBitmap(video);
      const frame = await wait<any>((ok, fail) => {
        worker.onmessage = ({ data }) => (data.error ? fail() : ok(data));
        worker.onerror = fail;
        worker.postMessage(
          {
            time,
            bitmap,
            generation: 0,
            neural,
            verify: neural,
            hands: true,
            body: false,
          },
          [bitmap],
        );
      });
      frame.bitmap.close();
      degraded ||= frame.degraded || frame.gazeError;
      const face = frame.faces.length === 1 ? frame.faces[0] : null;
      if (face?.gaze === null) gazeRejected++;
      if (face) {
        const [x, y, r, b] = face.box;
        if (
          !prev ||
          Math.hypot(x + r - prev[0] - prev[2], y + b - prev[1] - prev[3]) >
            Math.min(r - x, prev[2] - prev[0])
        )
          track++;
      }
      prev = face?.box;
      samples.push({
        ...observe(
          frame,
          face,
          video.videoWidth,
          video.videoHeight,
          face ? track : 0,
        ),
        voice: voiceAt(rows, Math.floor(time / 20)),
      });
      progress(
        Math.floor((samples.length / Math.ceil(d.duration / 200)) * 100),
      );
    }
    return {
      samples,
      degraded,
      gazeRejected: neural ? gazeRejected : undefined,
    };
  } finally {
    worker.terminate();
    video.removeAttribute("src");
    video.load();
  }
}
