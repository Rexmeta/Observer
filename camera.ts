// Serve the built module, worker, WASM and models on the host's own origin.
import { observe } from "./observation";
export async function startObservation({
  consent,
  record = false,
  stream,
  clock,
  send,
  upload,
  onError,
}: {
  consent: boolean;
  record?: boolean;
  stream?: MediaStream;
  clock: () => number;
  send: (batch: any) => Promise<unknown>;
  upload?: (media: Blob) => Promise<unknown>;
  onError: (e: unknown) => void;
}) {
  if (consent !== true || (record && !upload))
    throw Error("Consent and the selected storage mode are required");
  const owned = !stream;
  const source =
    stream ??
    (await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 } },
      audio: false,
    }));
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  const worker = new Worker(new URL("./vision.ts", import.meta.url), {
    type: "module",
  });
  let timer = 0,
    busy = false,
    ended = false,
    track = 0,
    last: any = null,
    lastTime = -1;
  let recorder: MediaRecorder | undefined;
  const chunks: Blob[] = [],
    queue: any[] = [];
  let active: Promise<void> | undefined;
  function flush() {
    if (active) return active;
    if (!queue.length) return Promise.resolve();
    const samples = queue.slice(0, 100);
    active = Promise.resolve()
      .then(() => send({ consent: true, samples }))
      .then(() => {
        queue.splice(0, samples.length);
      })
      .finally(() => {
        active = undefined;
      });
    return active;
  }
  function release() {
    clearInterval(timer);
    worker.terminate();
    video.srcObject = null;
    if (owned) source.getTracks().forEach((t) => t.stop());
  }
  function fail(e: any) {
    if (ended) return;
    ended = true;
    if (recorder?.state === "recording") recorder.stop();
    release();
    onError(e);
  }
  worker.onerror = fail;
  worker.onmessage = ({ data }) => {
    busy = false;
    if (data.error) {
      fail(new Error(data.error));
      return;
    }
    data.bitmap.close();
    const f = data.faces.length === 1 ? data.faces[0] : null;
    if (
      f &&
      (!last ||
        data.time - lastTime > 800 ||
        Math.abs(f.box[0] - last.box[0]) > (last.box[2] - last.box[0]) * 0.6)
    )
      track++;
    queue.push(
      observe(data, f, video.videoWidth, video.videoHeight, f ? track : 0),
    );
    last = f;
    lastTime = data.time;
    if (queue.length >= 10) flush().catch(onError);
  };
  try {
    video.srcObject = new MediaStream(source.getVideoTracks());
    await video.play();
    if (record) {
      recorder = new MediaRecorder(video.srcObject as MediaStream);
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.start(1000);
    }
    timer = window.setInterval(async () => {
      if (busy || ended || video.readyState < 2) return;
      busy = true;
      try {
        const time = Math.round(clock()),
          bitmap = await createImageBitmap(video);
        if (ended) {
          bitmap.close();
          return;
        }
        worker.postMessage(
          { bitmap, time, generation: 0, hands: true, body: false },
          [bitmap],
        );
      } catch (e) {
        fail(e);
      }
    }, 200);
  } catch (e) {
    release();
    throw e;
  }
  return async function stop() {
    if (ended) return;
    ended = true;
    const done =
      recorder && recorder.state !== "inactive"
        ? new Promise<void>((ok) => {
            recorder!.onstop = () => ok();
            recorder!.stop();
          })
        : Promise.resolve();
    release();
    await done;
    while (queue.length) await flush();
    if (recorder) await upload!(new Blob(chunks, { type: recorder.mimeType }));
  };
}

// Mount only the approved supplement. The host retains its own report and styles.
export async function mountFeedback(element: HTMLElement, result: any) {
  const [{ createRoot }, { createElement }, { Feedback }] = await Promise.all([
    import("react-dom/client"),
    import("react"),
    import("./Feedback"),
  ]);
  const root = createRoot(element);
  if (result?.observerStatus === "approved")
    root.render(
      createElement(Feedback, { data: result.observerSupplement?.nonverbal }),
    );
  else root.render(null);
  return () => root.unmount();
}
