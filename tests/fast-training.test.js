import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const remote=fs.readFileSync(path.join(root,"src/remote.js"),"utf8");
const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
const server=fs.readFileSync(path.join(root,"server.js"),"utf8");

test("interface executa somente a renderizacao Three.js e o estado remoto Nebula",()=>{
 assert.match(html,/<script type="module" src="src\/remote\.js"><\/script>/);
 assert.doesNotMatch(html,/<script[^>]+src="mosca\.js"/);
 assert.match(remote,/\/api\/simulation\/step/);
 assert.match(remote,/\/api\/simulation\/snapshot/);
 assert.doesNotMatch(remote,/import .* from ["']\.\/cerebro_ia\.js/);
 assert.doesNotMatch(remote,/tensorflow|rapier/i);
});

test("treinamento fisico e por epocas envia lotes ao backend e preserva pesos entre episodios",()=>{
 assert.match(remote,/async function trainEpochs/);
 assert.match(remote,/Math\.min\(240, remaining\)/);
 assert.match(remote,/\/api\/simulation\/episode/);
 assert.match(remote,/if \(!snapshot\.alive \|\| advanced === 0\) break/);
 assert.match(remote,/\/api\/simulation\/step/);
});

test("taxa de aprendizado e configurada no processo Nebula, nao no navegador",()=>{
 assert.match(remote,/\/api\/config\/learning-rate/);
 assert.match(server,/runtime\.request\(\`RATE\|\$\{nextRate\}\`\)/);
 assert.match(server,/normalizeLearningRate/);
});

test("treinamento remoto informa limite conservador de episodios e nao promete quatro arenas",()=>{
 assert.match(html,/id="physics-episodes"[^>]*max="100"[^>]*value="1"/);
 assert.match(html,/Não são quatro arenas independentes/);
 assert.doesNotMatch(html,/lote padrão executa mil episódios em quatro arenas/i);
});

test("intervencoes ambientais sao encaminhadas ao backend Nebula",()=>{
 assert.match(remote,/\/api\/environment\/food/);
 assert.match(remote,/\/api\/environment\/water/);
 assert.match(remote,/\/api\/environment\/wind/);
 assert.match(remote,/\/api\/environment\/predator/);
 assert.doesNotMatch(html,/id="add-food"[^>]*disabled/);
 assert.doesNotMatch(html,/id="add-water"[^>]*disabled/);
 assert.doesNotMatch(html,/id="wind"[^>]*disabled/);
 assert.doesNotMatch(html,/id="predator"[^>]*disabled/);
});
