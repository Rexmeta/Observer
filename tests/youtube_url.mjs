import assert from "node:assert/strict";
import { youtubeTab, captureTab } from "../youtubeTab.ts";
const id = "aqz-KE-bpKQ",
  root = "https://www.youtube.com/watch?v=" + id;
for (const url of [
  "www.youtube.com/watch?list=xyz&v=" + id,
  "https://youtube.com/shorts/" + id,
  "https://music.youtube.com/watch?v=" + id,
  "https://youtu.be/" + id,
  "https://m.youtube.com/live/" + id,
  "https://www.youtube-nocookie.com/embed/" + id,
]) {
  assert.equal(youtubeTab(url).watch, root);
}
for (const url of [
  "https://youtube.com.fake.net/watch?v=" + id,
  "https://other.example/movie.mp4",
  "https://foo@www.youtube.com/watch?v=" + id,
  "https://youtube.com/playlist?list=a",
  "file:///tmp/video.mp4",
  "https://youtu.be/no",
])
  assert.equal(youtubeTab(url), null);
assert.equal(youtubeTab(root + "&t=1m15s&si=secret").watch, root + "&t=1m15s");
let stopped = false;
const video = {
  readyState: "live",
  getSettings: () => ({ displaySurface: "monitor" }),
  stop: () => {
    stopped = true;
  },
};
Object.defineProperty(globalThis, "navigator", {
  value: {
    mediaDevices: {
      getDisplayMedia: async () => ({
        getTracks: () => [video],
        getVideoTracks: () => [video],
      }),
    },
  },
});
await assert.rejects(captureTab(), /tab_only/);
assert.ok(stopped);
console.log("Video links and non-tab rejection passed");
