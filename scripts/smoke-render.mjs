import assert from "node:assert/strict";

const base = process.env.RENDER_BACKEND_URL || "https://drosophila-simulation-backend.onrender.com";
const expectedCommit = process.env.EXPECTED_COMMIT;
if (!expectedCommit) throw new Error("EXPECTED_COMMIT não configurado.");

async function get(route) {
  const response = await fetch(base + route, { signal: AbortSignal.timeout(15_000) });
  const payload = await response.json().catch(() => ({}));
  return { response, payload };
}

const deadline = Date.now() + 10 * 60 * 1000;
let ready = false;
let last = "Render ainda não publicou o commit esperado.";
while (Date.now() < deadline) {
  try {
    const result = await get("/readyz");
    last = JSON.stringify({ status: result.response.status, payload: result.payload });
    if (result.response.ok && result.payload.ok === true
      && result.payload.simulationAuthority === "nebula"
      && result.payload.commit === expectedCommit) {
      ready = true;
      break;
    }
  } catch (error) {
    last = error.message;
  }
  await new Promise(resolve => setTimeout(resolve, 10_000));
}
assert.equal(ready, true, `Render não ficou pronto no commit ${expectedCommit}: ${last}`);

const [health, config, persistence, snapshot] = await Promise.all([
  get("/healthz"), get("/api/config"), get("/api/persistence/status"), get("/api/simulation/snapshot"),
]);
assert.equal(health.response.ok, true);
assert.equal(health.payload.commit, expectedCommit);
assert.equal(config.response.ok, true);
assert.equal(config.payload.simulationAuthority, "nebula");
assert.ok(Number.isFinite(config.payload.learningRate));
assert.equal(persistence.response.ok, true);
assert.equal(persistence.payload.configured, true);
assert.equal(persistence.payload.durable, true);
assert.equal(persistence.payload.provider, "mongodb");
assert.equal(snapshot.response.ok, true);
assert.equal(typeof snapshot.payload.alive, "boolean");
assert.ok(Number.isFinite(snapshot.payload.steps));
console.log(`RENDER_BACKEND_SMOKE_OK commit=${expectedCommit} steps=${snapshot.payload.steps}`);
