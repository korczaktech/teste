import test from "node:test";
import assert from "node:assert/strict";
import { createAppServer, parseNebulaSnapshot, parseEvolution } from "../server.js";

function snapshotLine(step = 12) {
  return ["SNAP", step, 2.5, 0.8, 0.7, 0.2, 1, 1.2, -0.5, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.75, 2, 4, 90, 11, 0.0003, 0.2, 1, 10.5, 64, 2, 0.1, 2, -2, 0.1, -2, 1, 2, 0, 2, 2, 0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3, 0.4, -0.4, 0.5, -0.5].join("|");
}

test("snapshot Nebula é validado e convertido para o contrato HTTP", () => {
  const snapshot = parseNebulaSnapshot(snapshotLine());
  assert.equal(snapshot.steps, 12);
  assert.equal(snapshot.position.x, 1);
  assert.equal(snapshot.energy, 0.8);
  assert.equal(snapshot.alive, true);
  assert.equal(snapshot.motors.length, 10);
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
      if (command.startsWith("INIT|")) return snapshotLine(0);
      if (command.startsWith("RATE|")) return "OK|RATE";
      if (command.startsWith("BLEND|")) return "OK|BLEND";
      if (command.startsWith("STEP|")) return snapshotLine(24);
      if (command === "SNAPSHOT" || command === "RESET" || command === "EPISODE" || command === "FOOD" || command === "WATER" || command.startsWith("WIND|") || command.startsWith("PREDATOR|")) return snapshotLine(24);
      if (command.startsWith("EVOLVE|") || command === "EVOLUTION_BEST") return ["EVOLUTION", 12, 0.91, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0].join("|");
      if (command === "FOOD" || command === "WATER" || command.startsWith("WIND|") || command.startsWith("PREDATOR|")) return snapshotLine(24);
      if (command === "SAVE") return "OK|SAVE";
      if (command === "LOAD") return "OK|LOAD";
      throw new Error("comando desconhecido");
    },
    close() {},
  };
  const server = createAppServer({ worker });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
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
    const predator = await fetch(`${base}/api/environment/predator`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ active: true }),
    });
    assert.equal(predator.status, 200);
    assert.ok(commands.includes("FOOD"));
    assert.ok(commands.includes("WATER"));
    assert.ok(commands.includes("WIND|1|3.5"));
    assert.ok(commands.includes("PREDATOR|1"));

    const evolution = await fetch(`${base}/api/evolution/run`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ generations: 5 }),
    });
    assert.equal(evolution.status, 200);
    const evolved = await evolution.json();
    assert.equal(evolved.generation, 12);
    assert.ok(Math.abs(evolved.estimates.flight - 0.145) < 1e-9);
    const food = await fetch(`${base}/api/environment/food`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const water = await fetch(`${base}/api/environment/water`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const wind = await fetch(`${base}/api/environment/wind`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ active: true, power: 3 }) });
    const predator = await fetch(`${base}/api/environment/predator`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ active: true }) });
    assert.equal(food.status, 200);
    assert.equal(water.status, 200);
    assert.equal(wind.status, 200);
    assert.equal(predator.status, 200);
    assert.ok(commands.includes("FOOD"));
    assert.ok(commands.includes("WATER"));
    assert.ok(commands.includes("WIND|1|3"));
    assert.ok(commands.includes("PREDATOR|1"));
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
