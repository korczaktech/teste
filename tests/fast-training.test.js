import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const trainer=fs.readFileSync(path.join(root,"src/treinador_fisico.js"),"utf8");
const main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
const html=fs.readFileSync(path.join(root,"index.html"),"utf8");

test("treinador reutiliza sensores calculados no passo físico anterior",()=>{
 assert.match(trainer,/env\.currentState=this\.sensors\(env\)/);
 assert.match(trainer,/const states=active\.map\(env=>env\.currentState\)/);
 assert.match(trainer,/env\.currentState=result\.nextState/);
});

test("destilação LIF é limitada a 20 Hz durante o treino físico acelerado",()=>{
 assert.match(trainer,/teacherInterval=3/);
 assert.match(trainer,/this\.teacherInterval\/60/);
 assert.match(trainer,/env\.step%this\.teacherInterval===0/);
 assert.match(trainer,/env\.teacherDopamine\/this\.teacherInterval/);
});

test("treino físico usa fatias de CPU e não renderiza a cena durante o lote",()=>{
 const trainingBranch=main.slice(main.indexOf("function renderLoop(now){"),main.indexOf("\nfunction resetEpisode()"));
 assert.match(trainingBranch,/performance\.now\(\)\+12/);
 assert.match(trainingBranch,/physicsTrainer\.stepChunk\(32\)/);
 assert.match(trainingBranch,/if\(now-lastTrainingUI>=250\)\{updateUI\(\)/);
 assert.ok(trainingBranch.indexOf("return;")<trainingBranch.indexOf("renderer.render(scene,camera)"));
});

test("treinamento acelerado mantém PPO e transfere sinapses LIF ao concluir",()=>{
 assert.match(main,/physicsTrainer\.mergeTeachersInto\(neuralNetwork\)/);
 assert.match(main,/physicsTrainer\.getProgress\(\)/);
 assert.match(trainer,/this\.brain\.rememberTransition/);
 assert.match(trainer,/this\.brain\.train\(\)/);
});

test("lote padrão executa mil episódios em quatro arenas",()=>{
 assert.match(html,/id="physics-episodes"[^>]*value="250"/);
 assert.match(main,/parallel:4,episodeSteps:240,episodes,teacherInterval:3/);
});
