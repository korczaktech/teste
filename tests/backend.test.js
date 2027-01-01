import test from "node:test";
import assert from "node:assert/strict";
import { createAppServer, normalizeLearningRate } from "../server.js";

test("learning rate validates finite values and bounds", () => {
  assert.equal(normalizeLearningRate(0.0005), 0.0005);
  assert.throws(() => normalizeLearningRate(0), RangeError);
  assert.throws(() => normalizeLearningRate(0.02), RangeError);
  assert.throws(() => normalizeLearningRate(Number.NaN), RangeError);
});

test("backend exposes health and configurable learning rate", async () => {
  const server = createAppServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200);
    const healthState = await health.json();
    assert.equal(healthState.ok, false);
    assert.equal(healthState.simulationAuthority, "unavailable");

    const readiness = await fetch(`${base}/readyz`);
    assert.equal(readiness.status, 503);

    const updated = await fetch(`${base}/api/config/learning-rate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ learningRate: 0.001 }),
    });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).learningRate, 0.001);

    const config = await fetch(`${base}/api/config`);
    assert.equal((await config.json()).learningRate, 0.001);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
