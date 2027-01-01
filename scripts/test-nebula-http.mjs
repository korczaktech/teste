import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createAppServer, NebulaWorker } from "../server.js";

const binary = process.argv[2] ?? "/tmp/drosophila-server";
const stateDirectory = await mkdtemp(path.join(os.tmpdir(), "nebula-http-integration-"));
const worker = new NebulaWorker(binary);
const server = createAppServer({ worker, stateDirectory });
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
const base = `http://127.0.0.1:${server.address().port}`;

async function call(route, { method = "GET", body } = {}) {
  const response = await fetch(base + route, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = await response.json();
  assert.equal(response.ok, true, `${method} ${route}: HTTP ${response.status} ${JSON.stringify(payload)}`);
  return payload;
}

try {
  let readiness = null;
  const readyDeadline = Date.now() + 120_000;
  while (Date.now() < readyDeadline) {
    const response = await fetch(base + "/readyz");
    const payload = await response.json();
    if (response.ok && payload.ok === true) {
      readiness = payload;
      break;
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.ok(readiness, "processo Nebula não ficou pronto em 120 segundos");
  assert.equal(readiness.simulationAuthority, "nebula");
  const config = await call("/api/config");
  assert.equal(config.simulationAuthority, "nebula");
  assert.ok(config.learningRate > 0);

  const initial = await call("/api/simulation/snapshot");
  assert.equal(typeof initial.alive, "boolean");
  assert.equal(initial.steps, 0);
  const rate = await call("/api/config/learning-rate", { method: "POST", body: { learningRate: 0.001 } });
  assert.equal(rate.learningRate, 0.001);
  const blend = await call("/api/simulation/blend", { method: "POST", body: { brainBlend: 0.4 } });
  assert.equal(blend.brainBlend, 0.4);

  const stepped = await call("/api/simulation/step", { method: "POST", body: { steps: 2 } });
  assert.equal(stepped.steps, 2);
  assert.ok(stepped.activeNeurons >= 0);
  for (const route of ["/api/environment/food", "/api/environment/water"]) {
    const snapshot = await call(route, { method: "POST", body: {} });
    assert.equal(typeof snapshot.alive, "boolean");
  }
  const wind = await call("/api/environment/wind", { method: "POST", body: { active: true, power: 3 } });
  assert.equal(wind.wind.active, true);
  assert.equal(wind.wind.power, 3);
  const predator = await call("/api/environment/predator", { method: "POST", body: { active: true } });
  assert.equal(predator.predator.active, true);

  const episode = await call("/api/simulation/episode", { method: "POST", body: {} });
  assert.equal(episode.steps, 0);
  const reset = await call("/api/simulation/reset", { method: "POST", body: {} });
  assert.equal(reset.steps, 0);
  const bestBefore = await call("/api/evolution/best");
  const evolved = await call("/api/evolution/run", { method: "POST", body: { generations: 1 } });
  assert.ok(evolved.generation > bestBefore.generation);

  const saved = await call("/api/simulation/save", { method: "POST", body: {} });
  assert.equal(saved.saved, true);
  assert.equal(saved.durable, false);
  const loaded = await call("/api/simulation/load", { method: "POST", body: {} });
  assert.equal(loaded.loaded, true);
  const persistence = await call("/api/persistence/status");
  assert.equal(persistence.configured, false);
  console.log("NEBULA_HTTP_INTEGRATION_OK");
} finally {
  const closed = once(server, "close");
  server.close();
  await closed;
  await Promise.race([once(worker.child, "exit"), new Promise(resolve => setTimeout(resolve, 5000))]);
  await rm(stateDirectory, { recursive: true, force: true });
}
