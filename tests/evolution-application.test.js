import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const bodySource=fs.readFileSync(path.join(root,"src/corpo_3d.js"),"utf8");
const mainSource=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
function loadBody(){
 const source=bodySource.replace("export class Corpo3D","class Corpo3D");
 const context={};vm.createContext(context);vm.runInContext(source+";globalThis.Corpo3D=Corpo3D",context);return context.Corpo3D;
}
test("genoma é validado e convertido em parâmetros físicos reais",()=>{
 const Corpo3D=loadBody(),fly=Object.create(Corpo3D.prototype);
 fly.cpgFrequency=24;const genes={wingPower:.9,wingBalance:.6,wingFrequency:.8,pitchStability:.7,rollStability:.8,yawControl:.5,forwardThrust:.7,fatigueResistance:.9,energyEfficiency:.8,landingControl:.6,foodSensitivity:.7,waterSensitivity:.7,feedingDrive:.72,drinkingDrive:.72,restThreshold:.62,exploration:.55,obstacleAvoidance:.7,navigation:.65};
 const applied=fly.applyEvolutionGenome({format:"drosophila-survival-genome-v2",genes});
 assert.equal(applied.wingPower,.9);assert.ok(Math.abs(fly.cpgFrequency-29.2)<1e-9);assert.equal(fly.evolutionGenome.energyEfficiency,.8);
 assert.throws(()=>fly.applyEvolutionGenome({format:"wrong",genes}),/inválido/);
});
test("o genoma gera comando de asa e sustentação no corpo físico",()=>{
 const Corpo3D=loadBody(),fly=Object.create(Corpo3D.prototype);let impulse;
 class Quaternion{constructor(x,y,z,w){Object.assign(this,{x,y,z,w})}}
 class Euler{setFromQuaternion(){this.x=0;this.y=0;this.z=0;return this}}
 Object.assign(fly,{T:{Quaternion,Euler},motor:new Float32Array(10),fatigue:0,cpgPhase:0,cpgFrequency:24,rb:{translation:()=>({x:0,y:1,z:0}),linvel:()=>({x:0,y:0,z:0}),rotation:()=>({x:0,y:0,z:0,w:1}),mass:()=>.03,angvel:()=>({x:0,y:0,z:0}),applyImpulse:value=>{impulse=value},applyTorqueImpulse:()=>{},setAngvel:()=>{}}});
 const genes={wingPower:.9,wingBalance:.5,wingFrequency:.8,pitchStability:.7,rollStability:.8,yawControl:.5,forwardThrust:.7,fatigueResistance:.9,energyEfficiency:.8,landingControl:.6,foodSensitivity:.7,waterSensitivity:.7,feedingDrive:.72,drinkingDrive:.72,restThreshold:.62,exploration:.55,obstacleAvoidance:.7,navigation:.65};
 fly.applyEvolutionGenome({format:"drosophila-survival-genome-v2",genes});const action=new Array(10).fill(0);action[0]=.8;action[1]=.8;fly.apply(action,1/60,{x:0,z:0});
 assert.ok(Math.abs(fly.motor[0]-.8)<1e-6&&Math.abs(fly.motor[1]-.8)<1e-6);assert.ok(fly.appliedLift>.5);assert.ok(impulse.y>0);
});
test("limpar genoma restaura frequência e remove reflexos evoluídos",()=>{
 const Corpo3D=loadBody(),fly=Object.create(Corpo3D.prototype);fly.cpgFrequency=24;
 const genes=Object.fromEntries(["wingPower","wingBalance","wingFrequency","pitchStability","rollStability","yawControl","forwardThrust","fatigueResistance","energyEfficiency","landingControl","foodSensitivity","waterSensitivity","feedingDrive","drinkingDrive","restThreshold","exploration","obstacleAvoidance","navigation"].map(k=>[k,.5]));
 fly.applyEvolutionGenome({format:"drosophila-survival-genome-v2",genes});fly.clearEvolutionGenome();
 assert.equal(fly.evolutionGenome,null);assert.equal(fly.cpgFrequency,24);
});
test("conclusão da evolução aplica o genoma e inicia teste com Rapier",()=>{
 assert.match(mainSource,/function applyAndTestEvolution\(\)/);
 assert.match(mainSource,/fly\.applyEvolutionGenome\(genome\)/);
 assert.match(mainSource,/evolutionTestActive=true/);
 assert.match(mainSource,/applyAndTestEvolution\(\)\}else setTimeout/);
 assert.match(mainSource,/world\.step\(\);fly\.sync\(\);if\(evolutionTestActive\)/);
});
test("interface mostra resultados medidos no teste físico",()=>{
 for(const id of ["evolution-test-status","evolution-test-flight","evolution-test-max-altitude"])assert.ok(html.includes('id="'+id+'"'));
 assert.match(mainSource,/evolutionTestFlight\.toFixed/);assert.match(mainSource,/evolutionTestMaxAltitude\.toFixed/);
});

test("validação de sobrevivência mede ciclo completo de 120 segundos",()=>{
 assert.match(mainSource,/evolutionTestDuration=MAX_LIFESPAN_SECONDS/);
 assert.match(mainSource,/evolutionTestFood\+\+/);assert.match(mainSource,/evolutionTestWater\+\+/);assert.match(mainSource,/evolutionTestRest\+=dt/);
 assert.doesNotMatch(mainSource,/speed=20|value="20"/);assert.match(mainSource,/speed=1;\$\("speed"\)\.value="1"/);assert.match(mainSource,/fly\.apply\(actions,dt,wind,lastSensors\)/);
 for(const id of ["evolution-test-food","evolution-test-water","evolution-test-rest","evolution-survival","evolution-food-estimate","evolution-water-estimate"])assert.ok(html.includes('id="'+id+'"'));
});

test("genoma não impõe busca, direção ou ingestão ao corpo",()=>{
 const Corpo3D=loadBody(),fly=Object.create(Corpo3D.prototype);let impulses=[];
 class Quaternion{constructor(x,y,z,w){Object.assign(this,{x,y,z,w})}}
 class Euler{setFromQuaternion(){this.x=0;this.y=0;this.z=0;return this}}
 const rb={translation:()=>({x:0,y:.2,z:0}),linvel:()=>({x:0,y:0,z:0}),rotation:()=>({x:0,y:0,z:0,w:1}),mass:()=>.03,angvel:()=>({x:0,y:0,z:0}),applyImpulse:v=>impulses.push(v),applyTorqueImpulse:()=>{},setAngvel:()=>{}};
 Object.assign(fly,{T:{Quaternion,Euler},motor:new Float32Array(10),fatigue:0,cpgPhase:0,cpgFrequency:24,rb});
 const genes={wingPower:.8,wingBalance:.5,wingFrequency:.5,pitchStability:.5,rollStability:.5,yawControl:.5,forwardThrust:.5,fatigueResistance:.5,energyEfficiency:.5,landingControl:.5,foodSensitivity:1,waterSensitivity:1,feedingDrive:.9,drinkingDrive:.8,restThreshold:.6,exploration:1,obstacleAvoidance:.5,navigation:1};
 fly.applyEvolutionGenome({format:"drosophila-survival-genome-v2",genes});
 const sensors=new Array(21).fill(0);sensors[0]=.8;sensors[1]=.2;sensors[15]=.5;sensors[16]=1;sensors[17]=0;
 fly.apply(new Array(10).fill(0),1/60,{x:0,z:0},sensors);
 assert.equal(fly.motor[8],0);assert.equal(fly.motor[4],0);
 assert.ok(impulses.every(v=>Math.hypot(v.x,v.y,v.z)<1e-9),"nenhum impulso de busca é injetado pelo genoma");
});
test("fadiga não sobrescreve os comandos neurais das asas no solo",()=>{
 const Corpo3D=loadBody(),fly=Object.create(Corpo3D.prototype);
 class Quaternion{constructor(x,y,z,w){Object.assign(this,{x,y,z,w})}}
 class Euler{setFromQuaternion(){this.x=0;this.y=0;this.z=0;return this}}
 Object.assign(fly,{T:{Quaternion,Euler},motor:new Float32Array(10),fatigue:0,cpgPhase:0,cpgFrequency:24,rb:{translation:()=>({x:0,y:.2,z:0}),linvel:()=>({x:0,y:0,z:0}),rotation:()=>({x:0,y:0,z:0,w:1}),mass:()=>.03,angvel:()=>({x:0,y:0,z:0}),applyImpulse:()=>{},applyTorqueImpulse:()=>{},setAngvel:()=>{}}});
 const genes={wingPower:.9,wingBalance:.5,wingFrequency:.5,pitchStability:.5,rollStability:.5,yawControl:.5,forwardThrust:.5,fatigueResistance:.5,energyEfficiency:.5,landingControl:.5,foodSensitivity:.5,waterSensitivity:.5,feedingDrive:.5,drinkingDrive:.5,restThreshold:.3,exploration:.5,obstacleAvoidance:.5,navigation:.5};
 fly.applyEvolutionGenome({format:"drosophila-survival-genome-v2",genes});fly.fatigue=.9;const sensors=new Array(21).fill(0);sensors[17]=.9;sensors[15]=1;sensors[16]=1;
 const action=new Array(10).fill(0);action[0]=.8;action[1]=.7;fly.apply(action,1/60,{x:0,z:0},sensors);
 assert.ok(Math.abs(fly.motor[0]-.8)<1e-6&&Math.abs(fly.motor[1]-.7)<1e-6);
});
