import assert from "node:assert/strict";
import { observe } from "../observation.ts";
import { Monitor } from "../signals.ts";
const eye = (x) => [
  [x - 0.05, 0.4],
  [x - 0.02, 0.38],
  [x + 0.02, 0.38],
  [x + 0.05, 0.4],
  [x + 0.02, 0.42],
  [x - 0.02, 0.42],
];
const f = {
  box: [0.25, 0.1, 0.75, 0.9],
  pts: [
    [0.4, 0.4],
    [0.6, 0.4],
    [0.43, 0.61],
    [0.57, 0.63],
    [0.5, 0.61],
    [0.5, 0.65],
    [0.5, 0.5],
  ],
  brows: [Array(5).fill([0.4, 0.3]), Array(5).fill([0.6, 0.32])],
  eyes: [eye(0.4), eye(0.6)],
  pose: [11, 5, 2],
};
const obs = (w, extra = {}, face = f) =>
  observe({ time: 0, faces: [face], ...extra }, face, w, w, 1);
const row = obs(500);
assert.equal(row.quality, "usable");
assert.deepEqual(row.detail, {
  yaw: 11,
  pitch: 5,
  roll: 2,
  eyeL: 40,
  eyeR: 40,
  browL: 50,
  browR: 40,
  cornerL: 10,
  cornerR: 0,
});
assert.equal(obs(500, { low: true }).detail, undefined);
assert.equal(obs(70).detail, undefined);
assert.deepEqual(obs(100).detail, { yaw: 11, pitch: 5, roll: 2 });
const side = obs(500, {}, { ...f, pose: [52, 2, 8] });
assert.equal(side.quality, "side");
assert.equal(side.detail.browR, undefined);
const covered = obs(500, { hands: true, lines: [Array(5).fill([0.5, 0.61])] });
assert.equal(covered.quality, "partial");
assert.equal(covered.detail.eyeL, 40);
assert.equal(covered.detail.cornerL, undefined);
assert.equal(covered.detail.yaw, undefined);
const frame = (time, value = 30, extra = {}) => ({
  ...row,
  time,
  detail: { ...row.detail, eyeL: value, eyeR: value },
  ...extra,
});
function seeded() {
  const m = new Monitor();
  for (let t = 0; t < 1000; t += 50) m.frame(frame(t));
  return m;
}
for (const invalid of [
  null,
  { track: 2 },
  { quality: "partial" },
  { detail: {} },
  { time: 1150 },
]) {
  const m = seeded();
  m.frame(frame(1000, 8));
  m.frame(frame(1050, 7, invalid || {}));
  m.frame(frame(invalid?.time ? 1200 : 1100));
  assert.equal(
    m.log.some((x) => x.kind === "eyeDip"),
    !invalid,
  );
}
const m = seeded();
for (const time of [1000, 1050])
  m.frame(
    frame(time, 30, { detail: { ...row.detail, eyeL: 5, eyeR: 30, yaw: 29 } }),
  );
assert.deepEqual(m.log.map((s) => s.kind).sort(), ["eyeGap", "yaw"]);
console.log("Part quality, blink, asymmetric change and pose PASS");
