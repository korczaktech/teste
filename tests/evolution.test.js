import test from "node:test";
import assert from "node:assert/strict";
import {EvolucaoDrosophila} from "../src/evolucao.js";

test("evolução é determinística para a mesma semente",()=>{
 const a=new EvolucaoDrosophila({seed:42}),b=new EvolucaoDrosophila({seed:42});
 a.run(100);b.run(100);
 assert.deepEqual(a.exportBest(),b.exportBest());
});
test("cada geração preserva elite e mantém genes limitados",()=>{
 const e=new EvolucaoDrosophila({populationSize:16,seed:7});
 e.run(250);
 assert.equal(e.generation,250);
 assert.ok(e.population.every(g=>g.length===18&&Array.from(g).every(v=>v>=0&&v<=1)));
 assert.ok(Number.isFinite(e.bestFitness));
});
test("o genoma exportado contém os dezoito parâmetros e métricas",()=>{
 const e=new EvolucaoDrosophila();e.run(10);
 const result=e.exportBest();
 assert.equal(result.format,"drosophila-survival-genome-v2");
 assert.equal(Object.keys(result.genes).length,18);
 assert.ok(result.metrics.flightSeconds>=0&&result.metrics.flightSeconds<=120);
});
test("seleção não perde o melhor indivíduo já encontrado",()=>{
 const e=new EvolucaoDrosophila({seed:123});
 e.run(50);const best=e.bestFitness;
 e.run(50);assert.ok(e.bestFitness>=best);
});

test("fitness de vida completa inclui alimento, água, descanso e sobrevivência",()=>{
 const e=new EvolucaoDrosophila({seed:99});e.run(20);const m=e.exportBest().metrics;
 for(const key of ["survival","foodAccess","waterAccess","restQuality","flightSeconds"])assert.ok(Number.isFinite(m[key]),key);
 assert.ok(m.survival>=0&&m.survival<=1);
});
test("genoma v2 exporta 18 parâmetros de vida completa",()=>{
 const e=new EvolucaoDrosophila();e.run(2);const g=e.exportBest();
 assert.equal(g.format,"drosophila-survival-genome-v2");assert.equal(Object.keys(g.genes).length,18);
 for(const key of ["foodSensitivity","waterSensitivity","feedingDrive","drinkingDrive","restThreshold","exploration","obstacleAvoidance","navigation"])assert.ok(key in g.genes);
});
