import assert from "node:assert/strict";
import { Monitor } from "../signals.ts";
function face(time, brow = 30, quality = "usable", track = 1, shoulder = 0) {
  return { time, track, quality, tilt: 0, brow, mouth: 8, shoulder };
}
function setup() {
  const m = new Monitor();
  for (let t = 0; t < 1000; t += 50) m.frame(face(t));
  return m;
}
const m = setup();
m.frame(face(1000, 38));
m.frame(face(1050, 39));
m.frame(face(1100));
assert.deepEqual(
  m.log.find((x) => x.kind === "brief"),
  { time: 1000, track: 1, kind: "brief", duration: 100, base: 30, value: 39 },
);
for (const interruption of [
  face(1050, 38, "side"),
  face(1050, 38, "usable", 2),
  face(1200, 38),
  face(1050, 30),
]) {
  const n = setup();
  n.frame(face(1000, 38));
  n.frame(interruption);
  n.frame(face(interruption.time + 50));
  assert.ok(!n.log.some((x) => x.kind === "brief"));
}
const n = setup();
n.frame(face(1000, 30, "usable", 1, 14));
n.frame(face(1050, 30, "usable", 1, 16));
assert.equal(n.log[0].kind, "shoulder");
const baseline = Array(50).fill([-30, 150, true, false]);
const loud = Array(10).fill([-18, 230, true, false]);
n.audio([...baseline, ...loud], 60, 60000);
assert.deepEqual(
  n.log
    .slice(0, 2)
    .map((x) => x.kind)
    .sort(),
  ["level", "pitch"],
);
assert.equal(n.log[0].time, 61000);
n.audio(
  [...baseline, ...Array(50).fill([-70, null, false, false])],
  100,
  60000,
);
assert.ok(n.log.some((x) => x.kind === "pause"));
const quiet = new Monitor();
quiet.audio([...baseline, ...loud.map((r) => [...r.slice(0, 3), true])], 60, 0);
assert.equal(quiet.log.length, 0);
console.log("Signal checks passed");
