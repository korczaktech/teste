import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const remote = fs.readFileSync(path.join(root, "src/remote.js"), "utf8");
const server = fs.readFileSync(path.join(root, "server.js"), "utf8");
const simulation = fs.readFileSync(path.join(root, "backend/simulacao.nbx"), "utf8");
const network = fs.readFileSync(path.join(root, "backend/rede_neuronal.nbx"), "utf8");

test("treinamento por episódios é sequencial e executado pelo backend Nebula", () => {
  assert.match(html, /id="physics-episodes"[^>]*value="1"/);
  assert.match(remote, /async function trainEpochs/);
  assert.match(remote, /api\("\/api\/simulation\/episode"/);
  assert.match(server, /url\.pathname === "\/api\/simulation\/episode"/);
  assert.doesNotMatch(html, /quatro arenas independentes/);
});

test("reinício de episódio preserva a política e os pesos sinápticos", () => {
  assert.match(simulation, /r\.cerebro= s\.cerebro|var r:Simulacao=s/);
  assert.match(simulation, /reiniciar_estado_rede\(s\.rede\)/);
  assert.match(network, /r\.peso\[indice\]/);
  const reset = network.slice(network.indexOf("publico funcao reiniciar_estado_rede"));
  assert.doesNotMatch(reset, /r\.peso\[[^\]]+\]\s*=/);
});

test("lotes físicos são limitados e usam timestep de 1/60 s", () => {
  assert.match(remote, /Math\.min\(240, remaining\)/);
  assert.match(server, /steps > 240/);
  assert.match(server, /0\.0166666667/);
});
