// Open only the canonical YouTube watch page. Do not forward playlist, token
// or tracking parameters from pasted links to the player or session store.
export function youtubeTab(input: string) {
  const raw = input.trim();
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw);
  } catch {
    return null;
  }
  if (u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  const path = u.pathname.replace(/\/$/, "");
  let id: string | null | undefined;
  if (host === "youtu.be") id = path.slice(1);
  else if (
    [
      "youtube.com",
      "www.youtube.com",
      "m.youtube.com",
      "music.youtube.com",
      "www.youtube-nocookie.com",
    ].includes(host)
  ) {
    id =
      path === "/watch"
        ? u.searchParams.get("v")
        : path.match(/^\/(?:shorts|embed|live)\/([\w-]+)$/)?.[1];
  } else return null;
  if (!id || !/^[-_a-zA-Z0-9]{11}$/.test(id)) return null;
  const watch = new URL("https://www.youtube.com/watch");
  watch.searchParams.set("v", id);
  const start =
    u.searchParams.get("t") ||
    u.searchParams.get("start") ||
    u.hash.match(/^#t=(.+)$/)?.[1];
  if (
    start &&
    /^(?:\d{1,6}|(?:\d{1,3}h)?(?:\d{1,3}m)?(?:\d{1,6}s)?)$/.test(start)
  )
    watch.searchParams.set("t", start);
  return { id, watch: watch.href };
}

export function openWatch(url: string) {
  window.open(url, "_blank", "noopener,noreferrer");
}

export async function captureTab() {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("unsupported");
  const source = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: "browser", frameRate: { ideal: 30, max: 30 } },
    audio: {
      suppressLocalAudioPlayback: false,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
    selfBrowserSurface: "exclude",
    monitorTypeSurfaces: "exclude",
    surfaceSwitching: "exclude",
    systemAudio: "exclude",
  } as DisplayMediaStreamOptions);
  const video = source.getVideoTracks()[0];
  if (
    !video ||
    video.readyState === "ended" ||
    video.getSettings().displaySurface !== "browser"
  ) {
    source.getTracks().forEach((track) => track.stop());
    throw new Error("tab_only");
  }
  return source;
}
