import assert from "node:assert/strict";
import { gazeRay } from "../gaze.ts";
const box = [0, 0, 800, 600],
  a = [300, 200],
  b = [400, 200];
const down = gazeRay(a, b, 4, 8, false, box);
assert.ok(down.ux > 0 && down.uy > 0);
const flipped = gazeRay(b, a, 4, 8, true, box);
assert.equal(flipped.ux, -down.ux);
assert.equal(flipped.uy, down.uy);
assert.equal(gazeRay(a, b, 1, 0, false, box), undefined);
assert.equal(gazeRay(a, b, NaN, 1, false, box), undefined);
assert.equal(gazeRay([10, 20], [75, 20], -10, 0, false, box), undefined);
const tilted = gazeRay(a, [400, 300], 0, 7, false, box);
assert.ok(tilted.ux < 0 && tilted.uy > 0);
for (let i = 0; i < 360; i++) {
  const ray = gazeRay(a, b, 15 * Math.cos(i), 15 * Math.sin(i), false, box);
  const [x, y] = ray.at(1);
  assert.ok(
    x > ray.radius &&
      x < 800 - ray.radius &&
      y > ray.radius &&
      y < 600 - ray.radius,
  );
}
console.log("Gaze direction, mirroring, roll and bounds PASS");
