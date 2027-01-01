import assert from "node:assert/strict";
import test from "node:test";
import { createAppServer } from "../server.js";

function snapshotLine(step) {
  return ["SNAP", step, 0.1, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.0003, 0, 1, 0, 150000, 2, 0.1, 2, -2, 0.1, -2, 0, 0, 0, 0, 0, 0, ...Array(10).fill(0), 0, 0, 0, 0].join("|");
}

test("autosave envia pesos Nebula ao provedor durável após uma mutação", async () => {
  const commands = [];
  const saves = [];
  const worker = {
    async request(command) {
      commands.push(command);
      if (command === "PING") return "PONG";
      if (command.startsWith("INIT|")) return snapshotLine(0);
      if (command.startsWith("STEP|")) return snapshotLine(1);
      if (command.startsWith("SAVE|")) return "OK|SAVE";
      throw new Error(`Comando inesperado: ${command}`);
    },
    close() {},
  };
  const persistence = {
    async connect() {},
    async load() { return null; },
    async save(directory, metadata) { saves.push({ directory, metadata }); },
    async close() {},
  };
  const server = createAppServer({
    worker,
    persistence,
    stateDirectory: "/tmp/drosophila-autosave-test",
    autosaveIntervalMs: 20,
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const ready = await fetch(base + "/readyz");
    assert.equal(ready.status, 200);
    const step = await fetch(base + "/api/simulation/step", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ steps: 1 }),
    });
    assert.equal(step.status, 200);

    const deadline = Date.now() + 2_000;
    while (saves.length === 0 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(saves.length, 1, "autosave não persistiu a mutação dentro do prazo");
    assert.equal(saves[0].metadata.learningRate, 0.0003);
    assert.equal(saves[0].metadata.brainBlend, 0);
    assert.ok(commands.some(command => command.startsWith("SAVE|")));
    const status = await fetch(base + "/api/persistence/status").then(response => response.json());
    assert.equal(status.dirty, false);
    assert.equal(status.durable, true);
    assert.ok(status.lastSavedAt);
  } finally {
    const closed = new Promise(resolve => server.once("close", resolve));
    server.close();
    await closed;
  }
});
