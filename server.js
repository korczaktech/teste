import http from "node:http";
import { URL } from "node:url";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import readline from "node:readline";
import { createMongoPersistence } from "./mongo-persistence.js";

const PORT = Number(process.env.PORT || 10000);
const HOST = "0.0.0.0";
const DEFAULT_LEARNING_RATE = 0.0003;
const MIN_LEARNING_RATE = 0.000001;
const MAX_LEARNING_RATE = 0.01;
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_BINARY = process.env.NEBULA_BACKEND_BIN || path.join(ROOT, "runtime", "nebula-backend");
const BUILD_COMMIT = process.env.RENDER_GIT_COMMIT || process.env.GITHUB_SHA || null;

export function normalizeLearningRate(value) {
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate < MIN_LEARNING_RATE || rate > MAX_LEARNING_RATE) {
    throw new RangeError(`learningRate deve estar entre ${MIN_LEARNING_RATE} e ${MAX_LEARNING_RATE}.`);
  }
  return rate;
}

function normalizeBlend(value) {
  const blend = Number(value);
  if (!Number.isFinite(blend) || blend < 0 || blend > 1) {
    throw new RangeError("brainBlend deve estar entre 0 e 1.");
  }
  return blend;
}

export function parseNebulaSnapshot(line) {
  const fields = String(line).split("|");
  if (fields[0] !== "SNAP" || fields.length < 51) {
    throw new Error("Snapshot Nebula inválido.");
  }
  const n = index => {
    const value = Number(fields[index]);
    if (!Number.isFinite(value)) throw new Error(`Campo numérico inválido no snapshot: ${index}.`);
    return value;
  };
  return {
    steps: n(1), age: n(2), energy: n(3), hydration: n(4), fatigue: n(5),
    position: { x: n(6), y: n(7), z: n(8) },
    rotation: { x: n(9), y: n(10), z: n(11) },
    velocity: { x: n(12), y: n(13), z: n(14) },
    reward: n(15), collisions: n(16), ppoUpdates: n(17), lifSpikes: n(18),
    synapseChanges: n(19), learningRate: n(20), dopamine: n(21), alive: n(22) === 1,
    totalReward: n(23), activeNeurons: n(24),
    food: { x: n(25), y: n(26), z: n(27) },
    water: { x: n(28), y: n(29), z: n(30) },
    wind: { active: n(31) === 1, power: n(32) },
    predator: { active: n(33) === 1, x: n(34), z: n(35) },
    resting: n(36) === 1,
    imitationError: n(47),
    imitationUpdates: n(48),
    needsRest: n(49) === 1,
    needsWater: n(50) === 1,
    motors: fields.slice(37, 47).map((value, index) => {
      const number = Number(value);
      if (!Number.isFinite(number)) throw new Error(`Canal motor inválido: ${index}.`);
      return number;
    }),
  };
}

export function parseEvolution(line) {
  const fields = String(line).split("|");
  if (fields[0] !== "EVOLUTION" || fields.length !== 13) throw new Error("Resultado evolutivo Nebula inválido.");
  const generation = Number(fields[1]);
  const fitness = Number(fields[2]);
  const genes = fields.slice(3).map(Number);
  if (!Number.isSafeInteger(generation) || !Number.isFinite(fitness) || genes.some(value => !Number.isFinite(value))) {
    throw new Error("Valores inválidos no resultado evolutivo.");
  }
  const [wingLeft, wingRight, leg, drag, sensory, foodBias, waterBias, rest, fatigue] = genes;
  const flight = Math.max(0, Math.min(1, wingLeft * 0.55 + wingRight * 0.45));
  const survival = Math.max(0, Math.min(1, flight * 0.45 + rest * 0.30 + (1 - fatigue) * 0.25));
  const food = 1 - Math.abs(foodBias - 0.5);
  const water = 1 - Math.abs(waterBias - 0.5);
  const restScore = 1 - Math.abs(rest - 0.45);
  const collision = Math.abs(drag - 0.5);
  return { generation, fitness, genes, estimates: { flight, survival, food, water, rest: restScore, collisions: collision, sensory, leg } };
}

export class NebulaWorker {
  constructor(binaryPath = DEFAULT_BINARY) {
    if (!existsSync(binaryPath)) throw new Error(`Binário Nebula não encontrado: ${binaryPath}`);
    this.child = spawn(binaryPath, [], { stdio: ["pipe", "pipe", "pipe"] });
    this.responses = [];
    this.waiters = [];
    this.closed = false;
    this.pending = [];
    this.requestOrder = 0;
    this.busy = false;
    this.lines = readline.createInterface({ input: this.child.stdout });
    this.lines.on("line", line => {
      const waiter = this.waiters.shift();
      if (waiter) waiter.resolve(line);
      else this.responses.push(line);
    });
    this.child.stderr.on("data", chunk => process.stderr.write(`[nebula] ${chunk}`));
    this.child.on("error", error => this.fail(error));
    this.child.on("exit", (code, signal) => {
      if (!this.closed) this.fail(new Error(`Processo Nebula encerrou (code=${code}, signal=${signal}).`));
    });
    this.ready = this.readLine().then(line => {
      if (line !== "READY") throw new Error(`Handshake Nebula inválido: ${line}`);
      return true;
    });
  }

  readLine(timeoutMs = 180_000) {
    if (this.responses.length) return Promise.resolve(this.responses.shift());
    if (this.closed) return Promise.reject(new Error("Processo Nebula indisponível."));
    return new Promise((resolve, reject) => {
      let timer;
      const waiter = {
        resolve: line => { clearTimeout(timer); resolve(line); },
        reject: error => { clearTimeout(timer); reject(error); },
      };
      timer = setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) this.waiters.splice(index, 1);
        reject(new Error(`Timeout aguardando resposta Nebula após ${timeoutMs} ms.`));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  fail(error) {
    this.closed = true;
    while (this.waiters.length) this.waiters.shift().reject(error);
    while (this.pending.length) this.pending.shift().reject(error);
  }

  request(command, timeoutMs = 180_000, priority = 10) {
    return new Promise((resolve, reject) => {
      if (this.closed || this.child.stdin.destroyed) {
        reject(new Error("Processo Nebula indisponível."));
        return;
      }
      this.pending.push({ command, timeoutMs, priority, order: this.requestOrder++, resolve, reject });
      this.pending.sort((a, b) => b.priority - a.priority || a.order - b.order);
      this.pump();
    });
  }

  async pump() {
    if (this.busy || this.closed) return;
    this.busy = true;
    try {
      await this.ready;
      while (this.pending.length && !this.closed) {
        const task = this.pending.shift();
        try {
          const response = this.readLine(task.timeoutMs);
          this.child.stdin.write(`${task.command}\n`);
          task.resolve(await response);
        } catch (error) {
          task.reject(error);
          this.closed = true;
          this.child.kill("SIGKILL");
          this.fail(error);
        }
      }
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy = false;
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.child.stdin.write("STOP\n"); } catch {}
    this.child.stdin.end();
    this.lines.close();
  }
}

async function readJson(req, limit = 4096) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new RangeError("Corpo da requisição excede o limite.");
  }
  return JSON.parse(body || "{}");
}

function sendJson(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}

export function createAppServer(options = {}) {
  const stateDirectory = path.resolve(options.stateDirectory || process.env.NEBULA_STATE_DIR || process.env.DROSOPHILA_DATA_DIR || "/tmp/drosophila-state");
  try { mkdirSync(stateDirectory, { recursive: true }); } catch (error) { console.error("Não foi possível preparar o diretório de estado:", error); }
  let learningRate = DEFAULT_LEARNING_RATE;
  let brainBlend = 0;
  let runtime = options.worker;
  let runtimeState = "unavailable";
  let latestSnapshot = null;
  const acceptSnapshot = line => {
    latestSnapshot = parseNebulaSnapshot(line);
    return latestSnapshot;
  };
  let persistence = options.persistence || null;
  let dirty = false;
  let mutationVersion = 0;
  let saveInFlight = null;
  let lastSavedAt = null;
  const markDirty = () => { dirty = true; mutationVersion += 1; };
  let saveTimer = null;
  if (runtime === undefined) {
    try {
      runtime = options.workerFactory ? options.workerFactory() : new NebulaWorker();
      if (!options.workerFactory) console.log(`Nebula worker spawned from ${DEFAULT_BINARY}.`);
    } catch (error) {
      console.error("Failed to initialize Nebula worker:", error);
      runtime = null;
    }
  }
  let runtimeReady = Promise.resolve(null);
  const persistState = async () => {
    if (saveInFlight) return saveInFlight;
    saveInFlight = (async () => {
      if (!runtime) throw new Error("Processo Nebula indisponível.");
      await runtimeReady;
      const versionAtStart = mutationVersion;
      const saved = await runtime.request(`SAVE|${stateDirectory}`);
      if (saved !== "OK|SAVE") throw new Error(`Falha ao serializar estado Nebula: ${saved}`);
      if (persistence) {
        await persistence.save(stateDirectory, { learningRate, brainBlend });
      }
      if (mutationVersion === versionAtStart) dirty = false;
      lastSavedAt = new Date().toISOString();
      return { saved: true, durable: Boolean(persistence), savedAt: lastSavedAt };
    })();
    try {
      return await saveInFlight;
    } finally {
      saveInFlight = null;
    }
  };
  const restoreState = async () => {
    if (!persistence) return null;
    const restored = await persistence.load(stateDirectory);
    if (!restored) return null;
    if (Number.isFinite(restored.learningRate)) learningRate = normalizeLearningRate(restored.learningRate);
    if (Number.isFinite(restored.brainBlend)) brainBlend = normalizeBlend(restored.brainBlend);
    const rateResult = await runtime.request(`RATE|${learningRate}`);
    const blendResult = await runtime.request(`BLEND|${brainBlend}`);
    if (rateResult !== "OK|RATE" || blendResult !== "OK|BLEND") {
      throw new Error("Não foi possível restaurar a configuração de treinamento.");
    }
    const loaded = await runtime.request(`LOAD|${stateDirectory}`);
    if (loaded !== "OK|LOAD") throw new Error(`Falha ao restaurar pesos persistidos: ${loaded}`);
    return parseNebulaSnapshot(await runtime.request("SNAPSHOT"));
  };
  if (runtime) {
    runtimeState = "starting";
    runtimeReady = (async () => {
      const pong = await runtime.request("PING");
      if (pong !== "PONG") throw new Error(`Handshake de protocolo Nebula inválido: ${pong}`);
      let snapshot = parseNebulaSnapshot(await runtime.request(`INIT|${learningRate}|${brainBlend}`));
      console.log("Núcleo Nebula inicializado; snapshot inicial recebido.");
      if (!persistence && options.persistenceFactory) persistence = await options.persistenceFactory();
      if (!persistence && process.env.MONGODB_URI) {
        persistence = createMongoPersistence({
          uri: process.env.MONGODB_URI,
          database: process.env.MONGODB_DB || "Drosophila",
          collection: process.env.MONGODB_COLLECTION || "training_state",
        });
      }
      if (persistence?.connect) {
        await persistence.connect();
        console.log("Persistência MongoDB Atlas conectada.");
      }
      if (persistence) {
        const restored = await restoreState();
        snapshot = restored || snapshot;
        console.log(restored ? "Treinamento anterior restaurado do MongoDB Atlas." : "Nenhum treinamento anterior encontrado; iniciando novo estado.");
      }
      latestSnapshot = snapshot;
      runtimeState = "live";
      if (persistence) {
        saveTimer = setInterval(() => {
          if (dirty && runtimeState === "live") {
            persistState().catch(error => console.error("Falha no autosave do treinamento:", error.message));
          }
        }, options.autosaveIntervalMs ?? 60000);
        saveTimer.unref?.();
      }
      return snapshot;
    })();
    runtimeReady.catch(error => {
      runtimeState = "failed";
      console.error("Falha ao inicializar o núcleo Nebula:", error);
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    res.setHeader("access-control-allow-origin", process.env.CORS_ORIGIN || "*");
    res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
    res.setHeader("access-control-allow-headers", "content-type");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }

    try {
      if (url.pathname === "/healthz" && req.method === "GET") {
        sendJson(res, 200, {
          ok: runtimeState === "live",
          service: "drosophila-simulation-backend",
          commit: BUILD_COMMIT,
          mode: runtimeState === "live" ? "nebula-live" : runtimeState === "starting" ? "nebula-starting" : runtimeState === "failed" ? "nebula-failed" : "nebula-not-built",
          simulationAuthority: runtimeState === "live" ? "nebula" : "unavailable",
          persistence: persistence ? "mongodb" : "local-only",
        });
        return;
      }

      if (url.pathname === "/readyz" && req.method === "GET") {
        sendJson(res, runtimeState === "live" ? 200 : 503, {
          ok: runtimeState === "live",
          commit: BUILD_COMMIT,
          simulationAuthority: runtimeState === "live" ? "nebula" : "unavailable",
          persistence: persistence ? "mongodb" : "local-only",
        });
        return;
      }

      if (url.pathname === "/api/config" && req.method === "GET") {
        sendJson(res, 200, {
          learningRate,
          learningRateRange: [MIN_LEARNING_RATE, MAX_LEARNING_RATE],
          brainBlend,
          simulationAuthority: runtimeState === "live" ? "nebula" : "unavailable",
          persistence: persistence ? "mongodb" : "local-only",
        });
        return;
      }

      if (url.pathname === "/api/persistence/status" && req.method === "GET") {
        sendJson(res, 200, { configured: Boolean(persistence), provider: persistence ? "mongodb" : "local-filesystem", durable: Boolean(persistence), dirty, saving: Boolean(saveInFlight), lastSavedAt });
        return;
      }

      if (url.pathname === "/api/config/learning-rate" && req.method === "POST") {
        const payload = await readJson(req);
        const nextRate = normalizeLearningRate(payload.learningRate);
        if (runtime) {
          await runtimeReady;
          const result = await runtime.request(`RATE|${nextRate}`);
          if (result !== "OK|RATE") throw new Error(`Resposta inesperada ao configurar taxa: ${result}`);
        }
        learningRate = nextRate;
        if (latestSnapshot) latestSnapshot.learningRate = nextRate;
        markDirty();
        sendJson(res, 200, { learningRate, applied: runtimeState === "live" });
        return;
      }

      if (url.pathname === "/api/simulation/blend" && req.method === "POST") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        const payload = await readJson(req);
        const nextBlend = normalizeBlend(payload.brainBlend);
        await runtimeReady;
        const result = await runtime.request(`BLEND|${nextBlend}`);
        if (result !== "OK|BLEND") throw new Error(`Resposta inesperada ao configurar blend: ${result}`);
        brainBlend = nextBlend;
        markDirty();
        sendJson(res, 200, { brainBlend });
        return;
      }

      if (url.pathname === "/api/simulation/step" && req.method === "POST") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        const payload = await readJson(req);
        const steps = Number(payload.steps ?? 1);
        if (!Number.isInteger(steps) || steps < 1 || steps > 2) {
          return sendJson(res, 400, { error: "steps deve ser inteiro entre 1 e 2 para manter os controles responsivos." });
        }
        await runtimeReady;
        const line = await runtime.request(`STEP|${steps}|0.0166666667`, 180_000, 0);
        markDirty();
        sendJson(res, 200, acceptSnapshot(line));
        return;
      }

      if (url.pathname === "/api/simulation/snapshot" && req.method === "GET") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        await runtimeReady;
        if (!latestSnapshot) acceptSnapshot(await runtime.request("SNAPSHOT"));
        sendJson(res, 200, latestSnapshot);
        return;
      }

      if (url.pathname === "/api/simulation/episode" && req.method === "POST") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        await runtimeReady;
        markDirty();
        sendJson(res, 200, acceptSnapshot(await runtime.request("EPISODE")));
        return;
      }

      if (url.pathname === "/api/simulation/reset" && req.method === "POST") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        await runtimeReady;
        markDirty();
        sendJson(res, 200, acceptSnapshot(await runtime.request("RESET")));
        return;
      }

      if (url.pathname === "/api/evolution/run" && req.method === "POST") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        const payload = await readJson(req);
        const generations = Number(payload.generations);
        if (!Number.isInteger(generations) || generations < 1 || generations > 1000000) {
          return sendJson(res, 400, { error: "generations deve ser inteiro entre 1 e 1000000." });
        }
        await runtimeReady;
        markDirty();
        let result = null;
        for (let completed = 0; completed < generations; completed += 1000) {
          const batch = Math.min(1000, generations - completed);
          result = await runtime.request(`EVOLVE|${batch}`, 600_000, 0);
        }
        sendJson(res, 200, parseEvolution(result));
        return;
      }

      if (url.pathname === "/api/evolution/best" && req.method === "GET") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        await runtimeReady;
        sendJson(res, 200, parseEvolution(await runtime.request("EVOLUTION_BEST")));
        return;
      }

      if (url.pathname === "/api/environment/food" && req.method === "POST") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        await runtimeReady;
        markDirty();
        sendJson(res, 200, acceptSnapshot(await runtime.request("FOOD")));
        return;
      }

      if (url.pathname === "/api/environment/water" && req.method === "POST") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        await runtimeReady;
        markDirty();
        sendJson(res, 200, acceptSnapshot(await runtime.request("WATER")));
        return;
      }

      if (url.pathname === "/api/environment/wind" && req.method === "POST") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        const payload = await readJson(req);
        if (typeof payload.active !== "boolean") return sendJson(res, 400, { error: "active deve ser booleano." });
        const active = payload.active;
        const power = Number(payload.power);
        if (!Number.isFinite(power) || power < 0 || power > 8) return sendJson(res, 400, { error: "power deve estar entre 0 e 8." });
        await runtimeReady;
        markDirty();
        sendJson(res, 200, acceptSnapshot(await runtime.request(`WIND|${active ? 1 : 0}|${power}`)));
        return;
      }

      if (url.pathname === "/api/environment/predator" && req.method === "POST") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        const payload = await readJson(req);
        if (typeof payload.active !== "boolean") return sendJson(res, 400, { error: "active deve ser booleano." });
        await runtimeReady;
        markDirty();
        sendJson(res, 200, acceptSnapshot(await runtime.request(`PREDATOR|${payload.active ? 1 : 0}`)));
        return;
      }

      if (url.pathname === "/api/simulation/save" && req.method === "POST") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        const result = await persistState();
        sendJson(res, 200, result);
        return;
      }

      if (url.pathname === "/api/simulation/load" && req.method === "POST") {
        if (!runtime) return sendJson(res, 503, { error: "nebula_backend_unavailable" });
        await runtimeReady;
        if (persistence) {
          const restored = await restoreState();
          if (!restored) return sendJson(res, 404, { error: "no_persisted_training_state" });
          latestSnapshot = restored;
          dirty = false;
          sendJson(res, 200, { loaded: true, durable: true, snapshot: restored });
        } else {
          const result = await runtime.request(`LOAD|${stateDirectory}`);
          if (result === "OK|LOAD") acceptSnapshot(await runtime.request("SNAPSHOT"));
          sendJson(res, result === "OK|LOAD" ? 200 : 502, { loaded: result === "OK|LOAD", durable: false, snapshot: latestSnapshot });
        }
        return;
      }

      sendJson(res, 404, { error: "not_found" });
    } catch (error) {
      const status = error instanceof RangeError || error instanceof SyntaxError ? 400 : 502;
      sendJson(res, status, { error: error.message || "internal_error" });
    }
  });

  server.on("close", () => {
    if (saveTimer) clearInterval(saveTimer);
    void (async () => {
      try {
        if (persistence && dirty && runtimeState === "live") await persistState();
      } catch (error) {
        console.error("Falha ao salvar treinamento durante encerramento:", error.message);
      } finally {
        runtime?.close?.();
        await persistence?.close?.();
      }
    })();
  });
  return server;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const server = createAppServer();
  server.listen(PORT, HOST, () => {
    console.log(`Drosophila backend listening on ${HOST}:${PORT}`);
  });
  const shutdown = () => server.close();
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
