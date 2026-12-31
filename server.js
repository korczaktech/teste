import http from "node:http";
import { URL } from "node:url";

const PORT = Number(process.env.PORT || 10000);
const HOST = "0.0.0.0";
const DEFAULT_LEARNING_RATE = 0.0003;
const MIN_LEARNING_RATE = 0.000001;
const MAX_LEARNING_RATE = 0.01;

export function normalizeLearningRate(value) {
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate < MIN_LEARNING_RATE || rate > MAX_LEARNING_RATE) {
    throw new RangeError(`learningRate deve estar entre ${MIN_LEARNING_RATE} e ${MAX_LEARNING_RATE}.`);
  }
  return rate;
}

export function createAppServer() {
  let learningRate = DEFAULT_LEARNING_RATE;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    res.setHeader("access-control-allow-origin", process.env.CORS_ORIGIN || "*");
    res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
    res.setHeader("access-control-allow-headers", "content-type");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    if (url.pathname === "/healthz" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: "drosophila-simulation-backend", mode: "backend-bootstrap" }));
      return;
    }
    if (url.pathname === "/api/config" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ learningRate, learningRateRange: [MIN_LEARNING_RATE, MAX_LEARNING_RATE], simulationAuthority: "migration-pending" }));
      return;
    }
    if (url.pathname === "/api/config/learning-rate" && req.method === "POST") {
      let body = "";
      req.on("data", chunk => {
        body += chunk;
        if (body.length > 4096) req.destroy();
      });
      req.on("end", () => {
        try {
          const payload = JSON.parse(body || "{}");
          learningRate = normalizeLearningRate(payload.learningRate);
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ learningRate }));
        } catch (error) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: error.message }));
        }
      });
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });
  return server;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  createAppServer().listen(PORT, HOST, () => {
    console.log(`Drosophila backend listening on ${HOST}:${PORT}`);
  });
}
