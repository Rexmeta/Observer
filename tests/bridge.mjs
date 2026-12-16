// Isolated test server only, with REST_KEYS configured.
import assert from "node:assert/strict";
import { observerBridge } from "../examples/roleplayx/bridge.mjs";
const open = observerBridge(process.env.OBSERVER_TOKEN);
const id = crypto.randomUUID();
const session = await open(id);
assert.equal((await open(id)).sessionId, session.sessionId);
const samples = Array.from({ length: 14 }, (_, i) => ({
  time: i * 200,
  track: 1,
  quality: "usable",
  tilt: i < 10 ? 0 : 9,
  brow: 15,
  mouth: 6,
}));
await session.observations({ consent: true, samples });
await session.utterance({
  id: "a",
  speakerId: "participant",
  text: "회의록을 확인하겠습니다.",
  startMs: 2000,
  endMs: 2800,
});
const original = { detailedFeedback: "original" };
assert.equal((await session.supplement(original)).observerStatus, "pending");
const ui = "http://127.0.0.1:" + process.env.PORT + "/";
const cookie = (await fetch(ui)).headers.get("set-cookie").split(";")[0];
const response = await fetch(ui + "ui/" + session.sessionId + "/approve", {
  method: "POST",
  headers: { cookie, "Content-Type": "application/json" },
  body: JSON.stringify({
    review: { approver: "test", items: [] },
    threshold: -40,
    versions: { a: 1 },
  }),
});
assert.ok(response.ok, await response.text());
const result = await session.supplement(original);
assert.deepEqual(
  result.observerSupplement.nonverbal.evidence.mentions[0].tags,
  ["verification"],
);
assert.equal(result.detailedFeedback, "original");
assert.equal(
  result.observerSupplement.nonverbal.tracks[0].events[0].context[0].id,
  "a",
);
await session.observations({
  consent: true,
  samples: [{ ...samples[0], time: 3200 }],
});
assert.deepEqual(await session.supplement(result), {
  ...original,
  observerStatus: "pending",
});
console.log("Bridge PASS");
