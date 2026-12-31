import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
function loadClass(file,className,globals={}){
 let source=fs.readFileSync(path.join(root,file),"utf8");
 source=source.replace(/^import .*;\s*$/gm,"").replace(/\bexport\s+(?=(class|const|function))/g,"");
 const context={...globals};vm.createContext(context);
 vm.runInContext(source+";globalThis.__exported="+className+";",context,{filename:file});
 return context.__exported;
}
function mockFly(Corpo3D){
 let impulse=null,angular={x:0,y:0,z:0};
 const fly=Object.create(Corpo3D.prototype);
 Object.assign(fly,{motor:new Float32Array(10),fatigue:0});
 fly.rb={rotation:()=>({x:0,y:0,z:0,w:1}),mass:()=>.03,angvel:()=>angular,applyImpulse:v=>{impulse=v},applyTorqueImpulse:()=>{},setAngvel:v=>{angular=v}};
 return {fly,getImpulse:()=>impulse};
}
function neutralSensors(){const s=new Array(21).fill(0);s[4]=.5;s[7]=1;s[15]=.5;s[16]=.5;return s}

test("comando vertical zero ou negativo remove sustentação",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D"),{fly,getImpulse}=mockFly(Corpo3D),action=new Array(10).fill(0);
 action[0]=-.8;action[1]=-.4;fly.apply(action,1/60,{x:0,z:0});
 assert.equal(fly.appliedLift,0);assert.equal(getImpulse().y,0);
});

test("CPG de 24 Hz modula sustentação e fadiga reduz o empuxo",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D"),a=mockFly(Corpo3D),b=mockFly(Corpo3D),action=new Array(10).fill(0);
 action[0]=.8;action[1]=.8;a.fly.apply(action,1/60,{x:0,z:0});b.fly.fatigue=.8;b.fly.apply(action,1/60,{x:0,z:0});
 assert.ok(Math.abs(a.fly.cpgPhase-(1/60*2*Math.PI*24))<1e-9);assert.ok(a.fly.appliedLift>.7);assert.ok(b.fly.appliedLift<a.fly.appliedLift*.25);
});

test("sensor de 21 canais sinaliza proximidade do teto e das paredes",()=>{
 class Vector3{constructor(x=0,y=0,z=0){Object.assign(this,{x,y,z})}applyQuaternion(){return this}clone(){return new Vector3(this.x,this.y,this.z)}negate(){this.x=-this.x;this.y=-this.y;this.z=-this.z;return this}add(v){this.x+=v.x;this.y+=v.y;this.z+=v.z;return this}normalize(){return this}}
 class Quaternion{constructor(x,y,z,w){Object.assign(this,{x,y,z,w})}}
 class Euler{setFromQuaternion(){this.x=0;this.z=0;return this}}
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D"),fly=Object.create(Corpo3D.prototype);
 Object.assign(fly,{T:{Vector3,Quaternion,Euler},energy:1,hydration:1,fatigue:0,contact:0});
 let position={x:0,y:2.85,z:0};
 fly.rb={translation:()=>position,linvel:()=>({x:0,y:0,z:0}),rotation:()=>({x:0,y:0,z:0,w:1}),angvel:()=>({x:0,y:0,z:0})};
 const sensors=fly.sensors(()=>4,0,()=>0,()=>0);assert.equal(sensors.length,21);assert.equal(sensors[14],1);
 position={x:4.9,y:1,z:0};assert.ok(fly.sensors(()=>4,0,()=>0,()=>0)[14]>.8);
});

test("metabolismo cobra energia e água no voo e recupera fadiga pousado",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D"),fly=Object.create(Corpo3D.prototype);
 Object.assign(fly,{energy:1,hydration:1,fatigue:0,health:1,appliedLift:1});
 fly.metabolize(1,{grounded:false});assert.ok(fly.energy<.99);assert.ok(fly.hydration<.999);assert.ok(fly.fatigue>0);
 const fatigue=fly.fatigue;fly.appliedLift=0;fly.metabolize(1,{grounded:false});assert.equal(fly.fatigue,fatigue,"queda sem repouso voluntário não recupera fadiga");fly.metabolize(1,{grounded:true,resting:true});assert.ok(fly.fatigue<fatigue,"repouso voluntário pousado deve recuperar fadiga");
});

test("glicose e água restauram reservas e emitem dopamina positiva",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D"),fly=Object.create(Corpo3D.prototype);
 Object.assign(fly,{energy:.2,hydration:.2,fatigue:0,health:1,appliedLift:0});
 const glucose=fly.metabolize(1/60,{grounded:true,food:true});assert.ok(fly.energy>.5);assert.equal(glucose.dopamine,.35);
 const water=fly.metabolize(1/60,{grounded:true,water:true});assert.ok(fly.hydration>.6);assert.equal(water.dopamine,.35);
});

test("privação, colisão forte e predador reduzem vida até a morte",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D"),fly=Object.create(Corpo3D.prototype);
 Object.assign(fly,{energy:0,hydration:0,fatigue:0,health:1,appliedLift:0});
 fly.metabolize(1,{grounded:true});assert.ok(fly.health<1);
 const before=fly.health;fly.metabolize(1,{grounded:true,impact:8,threat:1});assert.ok(fly.health<before);
 fly.takeDamage(2);assert.equal(fly.health,0);
});

test("sensor de colisão é codificado como sinal aversivo para a rede LIF",()=>{
 const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal(),sensors=neutralSensors();
 network._encodeSensors(sensors);const clear=network.sensorCommands[2];sensors[14]=1;network._encodeSensors(sensors);
 assert.ok(network.sensorCommands[2]<clear);assert.ok(network.sensorCommands[2]<0);
});

test("R-STDP altera pesos reais e os pesos treinados podem ser herdados",()=>{
 const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),teacher=new RedeNeuronal(),active=new RedeNeuronal(),sensors=neutralSensors(),target=new Array(10).fill(0);
 sensors[1]=1;target[0]=1;
 for(let i=0;i<20;i++)teacher.step(sensors,1/60,1,target);
 assert.ok(teacher.synapsesModified>0);assert.ok(teacher.synapseWeight.some(v=>v!==180));
 const changed=active.mergeSynapses([teacher]);assert.ok(changed>0);
 assert.ok(active.synapseWeight.some((v,i)=>v!==180));
});

test("herança combina pesos das arenas sem substituir o buffer sináptico",()=>{
 const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal(),a=new RedeNeuronal(),b=new RedeNeuronal(),weights=network.synapseWeight;
 a.synapseWeight[0]=210;b.synapseWeight[0]=190;const changed=network.mergeSynapses([a,b]);
 assert.equal(network.synapseWeight,weights);assert.equal(network.synapseWeight[0],200);assert.equal(changed,1);
});

test("punição de morte enfraquece elegibilidades recentes e mutação preserva herança",()=>{
 const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal(),sensors=neutralSensors(),target=new Array(10).fill(0);
 sensors[1]=1;target[0]=1;for(let i=0;i<20;i++)network.step(sensors,1/60,1,target);
 const before=network.synapsesModified;network.punishRecentEligibility(-1);assert.ok(network.synapsesModified>before,"dopamina negativa deve deprimir traços recentes");
 const buffer=network.synapseWeight;network.mutateSynapses(.015);assert.equal(network.synapseWeight,buffer);
});

test("treinamento físico usa dopamina por recompensa e transfere pesos para a rede ativa",()=>{
 const trainer=fs.readFileSync(path.join(root,"src/treinador_fisico.js"),"utf8"),main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
 assert.match(trainer,/teacherInterval=3/);assert.match(trainer,/env\.teacherDopamine\+=result\.dopamine/);assert.match(trainer,/teacher\.step\(states\[i\],this\.teacherInterval\/60,env\.teacherDopamine\/this\.teacherInterval,batch\.teacherActions\[i\]\)/);assert.match(trainer,/env\.step%this\.teacherInterval===0/);
 assert.match(trainer,/mergeTeachersInto\(network\)/);assert.match(trainer,/network\.mergeSynapses\(this\.teachers\)/);assert.match(trainer,/teacher\.synapseWeight\.set\(lifNetwork\.synapseWeight\)/);assert.match(main,/lifNetwork:neuralNetwork/);
 assert.match(main,/physicsTrainer\.mergeTeachersInto\(neuralNetwork\)/);
 assert.match(main,/neuralNetwork\.punishRecentEligibility\(-1\)/);
});

test("buffer de elegibilidade permanece pré-alocado em TypedArrays",()=>{
 const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal();
 assert.equal(network.eligEdgeIdx.length,100000);assert.equal(network.eligValue.length,100000);assert.equal(network.eligStep.length,100000);
 assert.equal(network.eligEdgeIdx.byteLength+network.eligValue.byteLength+network.eligStep.byteLength,1200000);
 assert.doesNotMatch(fs.readFileSync(path.join(root,"src/rede_neuronal.js"),"utf8"),/new Map\s*\(/);
});

test("UI expõe vida, geração, recorde e contagem de sinapses modificadas",()=>{
 const html=fs.readFileSync(path.join(root,"index.html"),"utf8"),main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
 for(const id of ["life","life-bar","generation","alive-time","best-alive","neuron-changes","physics-lif-updates"])assert.ok(html.includes('id="'+id+'"'));
 assert.match(main,/synapsesModified/);
});


test("hidratação basal cai a zero em 120 segundos sem água",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D"),fly=Object.create(Corpo3D.prototype);
 Object.assign(fly,{energy:1,hydration:1,fatigue:0,health:1,appliedLift:0});
 for(let i=0;i<120*60;i++)fly.metabolize(1/60,{grounded:true});
 assert.equal(fly.hydration,0);
});

test("voo consome água mais rápido que repouso",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D"),rest=Object.create(Corpo3D.prototype),flight=Object.create(Corpo3D.prototype);
 for(const fly of [rest,flight])Object.assign(fly,{energy:1,hydration:1,fatigue:0,health:1,appliedLift:0});
 flight.appliedLift=1;
 for(let i=0;i<600;i++){rest.metabolize(1/60,{grounded:true});flight.metabolize(1/60,{grounded:false})}
 assert.ok(flight.hydration<rest.hydration);
});
