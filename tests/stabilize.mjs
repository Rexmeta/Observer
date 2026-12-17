import assert from "node:assert/strict";
import { OverlayFilter } from "../stabilize.ts";
const filter = new OverlayFilter();
function sample(time, x, track = 1, reset = false) {
  filter.begin(track, time, reset);
  return filter.point(x / 1000, 1000) * 1000;
}
let sum = 0;
for (let i = 0; i < 100; i++) {
  const delta = sample(i * 40, 500 + (i % 2 ? 1 : -1)) - 500;
  sum += delta * delta;
}
const rms = Math.sqrt(sum / 100);
console.log("Synthetic ±1px at 25fps, overlay RMS", rms);
assert.ok(rms < 0.4);
assert.equal(sample(4000, 512), 512);
assert.equal(sample(4040, 513, 2), 513);
assert.equal(sample(4500, 514, 2), 514);
assert.equal(sample(4550, 515, 2, true), 515);
assert.equal(sample(4300, 516, 2), 516);
