import test from "node:test";
import assert from "node:assert/strict";
import { createAppServer, parseNebulaSnapshot, parseEvolution } from "../server.js";

function snapshotLine(step = 12) {
  return ["SNAP", step, 2.5, 0.8, 0.7, 0.2, 1, 1.2, -0.5, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.75, 2, 4, 90, 11, 0.0003, 0.2, 1, 10.5, 64, 2, 0.1, 2, -2, 0.1, -2, 1, 2, 0, 2, 2, 0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3, 0.4, -0.4, 0.5, -0.5, 0.05, 123, 1, 0].join("|");
}

test("snapshot Nebula é validado e convertido para o contrato HTTP", () => {
  const snapshot = parseNebulaSnapshot(snapshotLine());
  assert.equal(snapshot.steps, 12);
  assert.equal(snapshot.position.x, 1);
  assert.equal(snapshot.energy, 0.8);
  assert.equal(snapshot.alive, true);
  assert.equal(snapshot.motors.length, 10);
  assert.equal(snapshot.imitationError, 0.05);
  assert.equal(snapshot.imitationUpdates, 123);
  assert.equal(snapshot.needsRest, true);
  assert.equal(snapshot.needsWater, false);
  assert.equal(snapshot.wind.active, true);
  assert.equal(snapshot.wind.power, 2);
  assert.equal(snapshot.resting, false);
  assert.throws(() => parseNebulaSnapshot("SNAP|incompleto"));
});

test("API encaminha taxa, mistura LIF e passos ao processo Nebula", async () => {
  const commands = [];
  const worker = {
    async request(command) {
      commands.push(command);
      if (command === "PING") return "PONG";
      if (command.startsWith("INIT|")) return snapshotLine(0);
      if (command.startsWith("RATE|")) return "OK|RATE";
      if (command.startsWith("BLEND|")) return "OK|BLEND";
      if (command.startsWith("STEP|")) return snapshotLine(24);
      if (command === "SNAPSHOT" || command === "RESET" || command === "EPISODE" || command === "FOOD" || command === "WATER" || command.startsWith("WIND|") || command.startsWith("PREDATOR|")) return snapshotLine(24);
      if (command.startsWith("EVOLVE|") || command === "EVOLUTION_BEST") return ["EVOLUTION", 12, 0.91, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0].join("|");
      if (command === "FOOD" || command === "WATER" || command.startsWith("WIND|") || command.startsWith("PREDATOR|")) return snapshotLine(24);
      if (command.startsWith("SAVE|")) return "OK|SAVE";
      if (command.startsWith("LOAD|")) return "OK|LOAD";
      throw new Error("comando desconhecido");
    },
    close() {},
  };
  const server = createAppServer({ worker, stateDirectory: "/tmp/drosophila-adapter-test" });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const firstSnapshot = await fetch(`${base}/api/simulation/snapshot`);
    assert.equal(firstSnapshot.status, 200);
    assert.equal((await firstSnapshot.json()).steps, 0);
    assert.equal(commands.includes("SNAPSHOT"), false, "snapshot inicial deve vir do cache autoritativo");
    const rate = await fetch(`${base}/api/config/learning-rate`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ learningRate: 0.001 }),
    });
    assert.equal(rate.status, 200);
    assert.equal((await rate.json()).learningRate, 0.001);

    const blend = await fetch(`${base}/api/simulation/blend`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ brainBlend: 0.4 }),
    });
    assert.equal(blend.status, 200);

    const step = await fetch(`${base}/api/simulation/step`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ steps: 2 }),
    });
    assert.equal(step.status, 200);
    assert.equal((await step.json()).steps, 24);
    const refreshedSnapshot = await fetch(`${base}/api/simulation/snapshot`);
    assert.equal(refreshedSnapshot.status, 200);
    assert.equal((await refreshedSnapshot.json()).steps, 24);
    assert.equal(commands.includes("SNAPSHOT"), false, "GET snapshot não deve enfileirar um comando extra no worker");
    assert.ok(commands.includes("PING"));
    assert.ok(commands.some(command => command.startsWith("INIT|")));
    assert.ok(commands.includes("RATE|0.001"));
    assert.ok(commands.includes("BLEND|0.4"));
    assert.ok(commands.includes("STEP|2|0.0166666667"));

    const episode = await fetch(`${base}/api/simulation/episode`, {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    });
    assert.equal(episode.status, 200);

    for (const endpoint of ["food", "water"]) {
      const response = await fetch(`${base}/api/environment/${endpoint}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: "{}",
      });
      assert.equal(response.status, 200);
    }
    const wind = await fetch(`${base}/api/environment/wind`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ active: true, power: 3.5 }),
    });
    assert.equal(wind.status, 200);
    const badWind = await fetch(`${base}/api/environment/wind`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ active: "true", power: 12 }),
    });
    assert.equal(badWind.status, 400);
    const predator = await fetch(`${base}/api/environment/predator`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ active: true }),
    });
    assert.equal(predator.status, 200);
    assert.ok(commands.includes("FOOD"));
    assert.ok(commands.includes("WATER"));
    assert.ok(commands.includes("WIND|1|3.5"));
    assert.ok(commands.includes("PREDATOR|1"));

    const saved = await fetch(`${base}/api/simulation/save`, { method: "POST" });
    const loaded = await fetch(`${base}/api/simulation/load`, { method: "POST" });
    assert.equal(saved.status, 200);
    assert.equal(loaded.status, 200);
    assert.ok(commands.some(command => command.startsWith("SAVE|") && command.endsWith("/drosophila-adapter-test")), `SAVE command: ${commands.find(command => command.startsWith("SAVE|"))}`);
    assert.ok(commands.some(command => command.startsWith("LOAD|") && command.endsWith("/drosophila-adapter-test")), `LOAD command: ${commands.find(command => command.startsWith("LOAD|"))}`);

    const evolution = await fetch(`${base}/api/evolution/run`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ generations: 5 }),
    });
    assert.equal(evolution.status, 200);
    const evolved = await evolution.json();
    assert.equal(evolved.generation, 12);
    assert.ok(Math.abs(evolved.estimates.flight - 0.145) < 1e-9);
    assert.ok(commands.includes("EPISODE"));
    assert.ok(commands.includes("EVOLVE|5"));
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("sem binário Nebula, API declara indisponibilidade e não simula sucesso", async () => {
  const server = createAppServer({ worker: null });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await fetch(`${base}/healthz`);
    const status = await health.json();
    assert.equal(status.mode, "nebula-not-built");
    assert.equal(status.simulationAuthority, "unavailable");
    const step = await fetch(`${base}/api/simulation/step`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ steps: 1 }),
    });
    assert.equal(step.status, 503);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("resultado evolutivo valida geracao, fitness e dez genes", () => {
  const result = parseEvolution(["EVOLUTION", 12, 0.91, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0].join("|"));
  assert.equal(result.generation, 12);
  assert.equal(result.fitness, 0.91);
  assert.equal(result.genes.length, 10);
});
