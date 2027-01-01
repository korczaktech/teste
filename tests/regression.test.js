import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
function neutralSensors(){const sensors=new Array(21).fill(0);sensors[4]=.5;sensors[7]=.5;sensors[15]=.5;sensors[16]=.5;return sensors;}
function loadClass(file,className,globals={}) {
  let source=fs.readFileSync(path.join(root,file),"utf8");
  source=source.replace(/^import .*;\s*$/gm,"").replace(/\bexport\s+(?=(class|const|function))/g,"");
  const context={...globals};
  vm.createContext(context);
  vm.runInContext(source+";globalThis.__exported="+className+";",context,{filename:file});
  return context.__exported;
}

test("contrato sensorial e motor permanece 21 → 10",()=>{
  const source=fs.readFileSync(path.join(root,"src/cerebro_ia.js"),"utf8");
  assert.match(source,/SENSOR_COUNT\s*=\s*21/);
  assert.match(source,/MOTOR_COUNT\s*=\s*10/);
  const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
  for(const id of ["pause","ai-connection","speed","reset","save","load","brain-file","add-food","add-water","wind","predator","learning-chart","nerves"]) assert.match(html,new RegExp('id="'+id+'"'));
});

test("SistemaNervoso tem dez canais e todos iniciam sem disparo",()=>{
  const SistemaNervoso=loadClass("src/sistema_nervoso.js","SistemaNervoso");
  const nerves=new SistemaNervoso();
  assert.equal(nerves.channels.length,10);
  assert.ok(nerves.channels.every(n=>n.fatigue===0&&!n.blocked&&n.queue.length===0));
  assert.deepEqual(Array.from(nerves.send(new Array(10).fill(0),1/60)),new Array(10).fill(0));
});

test("nervo respeita latência antes de conduzir o pulso",()=>{
  const SistemaNervoso=loadClass("src/sistema_nervoso.js","SistemaNervoso");
  const nerves=new SistemaNervoso();
  const command=new Array(10).fill(0);command[0]=1;
  assert.equal(nerves.send(command,1/60)[0],0);
  assert.equal(nerves.send(command,1/60)[0],0);
  assert.ok(nerves.send(command,1/60)[0]>0);
});

test("bloqueio interrompe o nervo e descarta pulsos pendentes",()=>{
  const SistemaNervoso=loadClass("src/sistema_nervoso.js","SistemaNervoso");
  const nerves=new SistemaNervoso();
  const command=new Array(10).fill(0);command[0]=1;
  nerves.send(command,1/60);
  nerves.setBlocked(0,true);
  assert.equal(nerves.channels[0].queue.length,0);
  for(let i=0;i<8;i++)assert.equal(nerves.send(command,1/60)[0],0);
  nerves.setBlocked(0,false);
  assert.equal(nerves.send(command,1/60)[0],0);
});

test("fadiga aumenta com uso e recuperação reduz fadiga",()=>{
  const SistemaNervoso=loadClass("src/sistema_nervoso.js","SistemaNervoso");
  const nerves=new SistemaNervoso();
  const command=new Array(10).fill(0);command[0]=1;
  for(let i=0;i<120;i++)nerves.send(command,1/60);
  assert.ok(nerves.channels[0].fatigue>0);
  const before=nerves.channels[0].fatigue;
  for(let i=0;i<600;i++)nerves.send(new Array(10).fill(0),1/60);
  assert.ok(nerves.channels[0].fatigue<before);
});

test("reset limpa fadiga e filas de todos os nervos",()=>{
  const SistemaNervoso=loadClass("src/sistema_nervoso.js","SistemaNervoso");
  const nerves=new SistemaNervoso();
  for(const n of nerves.channels){n.fatigue=.7;n.queue.push({t:.1,v:1})}
  nerves.reset();
  assert.ok(nerves.channels.every(n=>n.fatigue===0&&n.queue.length===0));
});

test("configuração CCD pertence ao descritor Rapier, não ao corpo criado",()=>{
  const calls=[];
  const desc={setTranslation(){return this},setLinearDamping(){return this},setAngularDamping(){return this},enabledRotations(){return this},setCcdEnabled(v){calls.push(["descriptor",v]);return this}};
  const R={RigidBodyDesc:{dynamic:()=>desc},ColliderDesc:{ball:()=>({setDensity(){return this},setFriction(){return this},setRestitution(){return this}})}};
  const rb={};
  const world={createRigidBody(d){assert.equal(d,desc);return rb},createCollider(){return {}}};
  const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D",{window:{RAPIER:R}});
  const fly=Object.create(Corpo3D.prototype);
  fly.attachPhysics(world);
  assert.deepEqual(calls,[["descriptor",true]]);
  assert.equal(fly.rb,rb);
  assert.equal(typeof fly.rb.setCcdEnabled,"undefined");
});

test("vetor sensorial do corpo tem exatamente 21 valores finitos",()=>{
  class Vector3 {
    constructor(x=0,y=0,z=0){Object.assign(this,{x,y,z})}
    applyQuaternion(){return this}
    clone(){return new Vector3(this.x,this.y,this.z)}
    negate(){this.x=-this.x;this.y=-this.y;this.z=-this.z;return this}
    add(v){this.x+=v.x;this.y+=v.y;this.z+=v.z;return this}
    normalize(){return this}
  }
  class Quaternion{constructor(x,y,z,w){Object.assign(this,{x,y,z,w})}}
  class Euler{setFromQuaternion(){this.x=0;this.z=0;return this}}
  const T={Vector3,Quaternion,Euler};
  const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D");
  const fly=Object.create(Corpo3D.prototype);fly.T=T;fly.energy=.8;fly.hydration=.7;fly.fatigue=.2;fly.contact=1;
  fly.rb={translation:()=>({x:0,y:1,z:0}),linvel:()=>({x:0,y:0,z:0}),rotation:()=>({x:0,y:0,z:0,w:1}),angvel:()=>({x:0,y:0,z:0})};
  const sensors=fly.sensors(()=>2,.3,()=>.4,()=>.5);
  assert.equal(sensors.length,21);
  assert.ok(sensors.every(Number.isFinite));
  assert.deepEqual(Array.from(sensors.slice(0,4)),[.4,.4,.5,.5]);
  assert.deepEqual(Array.from(sensors.slice(15,18)),[.8,.7,.2]);assert.deepEqual(Array.from(sensors.slice(18)),[0,0,0]);
});

test("ambiente calcula gradiente e consome cada fonte uma única vez",()=>{
  const Ambiente3D=loadClass("src/ambiente_3d.js","Ambiente3D");
  const env=Object.create(Ambiente3D.prototype);env.food=[{x:0,z:0,group:{id:1}}];env.water=[];env.scene={removed:[],remove(g){this.removed.push(g)}};
  assert.equal(env.concentration(0,0,"food"),1);
  assert.ok(env.concentration(1,0,"food")>0);
  assert.equal(env.consume(0,0),"food");
  assert.equal(env.consume(0,0),null);
  assert.equal(env.food.length,0);
  assert.equal(env.scene.removed.length,1);
});

test("vento desligado é zero e vento ligado respeita intensidade",()=>{
  const Ambiente3D=loadClass("src/ambiente_3d.js","Ambiente3D");
  const env=Object.create(Ambiente3D.prototype);env.windOn=false;env.windPower=5;
  assert.equal(env.wind(0,0,1).x,0);
  assert.equal(env.wind(0,0,1).z,0);
  env.windOn=true;
  const wind=env.wind(0,0,1);
  assert.ok(Number.isFinite(wind.x)&&Number.isFinite(wind.z));
  assert.ok(Math.hypot(wind.x,wind.z)<=5*.12*Math.SQRT2+1e-9);
});

test("ameaça retorna intensidade limitada a 0..1",()=>{
  const Ambiente3D=loadClass("src/ambiente_3d.js","Ambiente3D");
  const env=Object.create(Ambiente3D.prototype);env.predators=[{group:{position:{x:0,z:0}}}];
  assert.equal(env.nearestThreat(0,0),1);
  assert.equal(env.nearestThreat(10,10),0);
});

test("telemetria acumula recompensa e limita histórico a 120 amostras",()=>{
  const Telemetria=loadClass("src/telemetria.js","Telemetria");
  const telemetry=new Telemetria();
  for(let i=0;i<125;i++)telemetry.record(i);
  assert.equal(telemetry.samples.length,120);
  assert.equal(telemetry.last,124);
  assert.equal(telemetry.reward,7750);
});

test("normalização do cérebro limita canais contínuos e orientações",()=>{
  const CerebroIA=loadClass("src/cerebro_ia.js","CerebroIA",{tf:{}});
  const brain=Object.create(CerebroIA.prototype);
  const values=brain.normalize([-4,2,...new Array(9).fill(.5),-2,2,4,-1,2,.5,.7,-2,2,4]);
  assert.equal(values.length,21);
  assert.equal(values[0],0);
  assert.equal(values[1],1);
  assert.equal(values[11],-1);
  assert.equal(values[12],1);
  assert.equal(values[13],1);
  assert.equal(values[14],0);
  assert.equal(values[15],1);
  assert.equal(values[18],-1);assert.equal(values[19],1);assert.equal(values[20],1);
});

test("estado salvo declara versão e dimensões do contrato",()=>{
  const source=fs.readFileSync(path.join(root,"src/cerebro_ia.js"),"utf8");
  assert.match(source,/format:"drosophila-brain-v2"/);
  assert.match(source,/sensorCount:SENSOR_COUNT/);
  assert.match(source,/motorCount:MOTOR_COUNT/);
  assert.match(source,/Arquivo de cérebro incompatível/);
});

test("loop de física usa passo fixo de 60 Hz e limite de passos por frame",()=>{
  const source=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
  assert.match(source,/const fixed=1\/60/);
  assert.match(source,/world\.timestep=fixed/);
  assert.match(source,/steps<40/);
  assert.match(source,/speed=1/);
});

test("organismo nasce no centro da arena e sincroniza o modelo antes do primeiro frame",()=>{
  const source=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
  assert.match(source,/fly\.rb\.setTranslation\(\{x:0,y:1,z:0\},true\)/);
  assert.match(source,/fly\.attachPhysics\(world\);fly\.rb\.setTranslation/);
  assert.match(source,/fly\.sync\(\)\}/);
  assert.match(source,/fly\.rb\.setTranslation\(\{x:0,y:1,z:0\},true\);fly\.rb\.setLinvel/);
});

test("todos os módulos importados pelo ponto de entrada existem",()=>{
  const source=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
  const imports=[...source.matchAll(/from\s+["'](\.\/[^"']+)["']/g)].map(m=>m[1]);
  for(const specifier of imports)assert.ok(fs.existsSync(path.join(root,"src",specifier.slice(2))),specifier);
});

test("todos os seletores estáticos usados pelo main existem na interface",()=>{
  const source=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
  const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
  const ids=[...source.matchAll(/\$\(["']([^"']+)["']\)/g)].map(m=>m[1]);
  const missing=[...new Set(ids)].filter(id=>!html.includes('id="'+id+'"')&&!html.includes("id='"+id+"'")&&!id.startsWith("nerve-"));
  assert.deepEqual(missing,[]);
});


test("rede spiking aloca 150 mil neurônios e CSR compacto",()=>{
  const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal();
  assert.equal(network.count,150000);assert.equal(network.membrane.length,150000);
  assert.ok(network.membrane.every(v=>v===-70));assert.equal(network.rowPtr.length,150001);
  assert.equal(network.colIdx.length,(150000-1280)*8);assert.equal(network.synapseWeight.length,(150000-1280)*8);assert.equal(network.inputCurrent.length,150000);assert.ok(network.rowPtr.byteLength+network.colIdx.byteLength+network.synapseWeight.byteLength+network.neuronSign.byteLength<7_000_000);
  assert.equal(network.neuronSign.length,150000);
  assert.ok(network.rowPtr[network.rowPtr.length-1]===network.colIdx.length);assert.equal(network.rowPtr[148720],network.colIdx.length);assert.ok(network.colIdx.every(v=>v<150000));
});
test("rede LIF fica silenciosa sem estímulo sensorial",()=>{
  const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal(),sensors=neutralSensors();
  for(let i=0;i<8;i++)network.step(sensors,1/60,0);
  assert.equal(network.totalSpikes,0);assert.equal(network.lastSpikes,0);
  assert.equal(network.activeCount,0);
});
test("sensores geram potenciais de ação e propagação CSR entre camadas",()=>{
  const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal(),sensors=neutralSensors();
  sensors[1]=1;network.step(sensors,1/60,0);assert.ok(network.lastSpikes>=64);
  const firstWave=network.lastSpikes;for(let i=0;i<20;i++)network.step(sensors,1/60,0);
  assert.ok(network.totalSpikes>firstWave);assert.ok(network.output[0]>0);
});
test("saída neuronal possui dez canais e respeita limites motores",()=>{
  const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal();
  const output=network.step(neutralSensors(),1/60,0);
  assert.equal(output.length,10);assert.ok(Array.from(output).every(v=>Number.isFinite(v)&&v>=-1&&v<=1));
});
test("rede rejeita dimensão sensorial e passo temporal inválidos",()=>{
  const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal();
  assert.throws(()=>network.step([1,2],1/60,0),/21 sensores/);
  assert.throws(()=>network.step(new Array(21).fill(0),.1,0),/50 ms/);
});
test("reset limpa estado ativo, traços e potenciais neuronais",()=>{
  const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal(),sensors=neutralSensors();sensors[1]=1;
  network.step(sensors,1/60,1);network.reset();
  assert.ok(network.membrane.every(v=>v===-70));assert.equal(network.totalSpikes,0);
  assert.equal(network.lastSpikes,0);assert.equal(network.output.every(v=>v===0),true);
  assert.equal(network.eligibilityCount,0);assert.equal(network.activeCount,0);
});
test("plasticidade R-STDP mantém traços esparsos e usa modulação dopaminérgica",()=>{
  const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal(),sensors=neutralSensors();sensors[1]=1;
  const teacher=new Array(10).fill(0);teacher[0]=1;for(let i=0;i<20;i++)network.step(sensors,1/60,1,teacher);
  assert.ok(network.eligibilityCount>0);assert.ok(network.eligibilityCount<=100000);
  assert.equal(Object.prototype.toString.call(network.synapseWeight),"[object Uint8Array]");assert.ok(network.synapseWeight.some(v=>v>180),"dopamina positiva deve potencializar sinapses elegíveis");
  const depressed=new RedeNeuronal();for(let i=0;i<20;i++)depressed.step(sensors,1/60,-1,teacher);assert.ok(depressed.synapseWeight.some(v=>v<180),"modulação negativa deve deprimir sinapses elegíveis");
});

test("buffer circular R-STDP é pré-alocado e não usa Map",()=>{
 const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal();
 assert.equal(network.eligEdgeIdx.length,100000);assert.equal(network.eligValue.length,100000);assert.equal(network.eligStep.length,100000);
 assert.equal(network.eligEdgeIdx.byteLength+network.eligValue.byteLength+network.eligStep.byteLength,1200000);
 assert.doesNotMatch(fs.readFileSync(path.join(root,"src/rede_neuronal.js"),"utf8"),/new Map\s*\(/);
});
test("teacher forcing gera traços sem falsificar a saída LIF avaliada",()=>{
 const RedeNeuronal=loadClass("src/rede_neuronal.js","RedeNeuronal"),network=new RedeNeuronal(),target=new Array(10).fill(0);target[0]=1;
 const output=network.step(neutralSensors(),1/60,0,target);
 assert.ok(network.lastTeacherError>.09);assert.equal(output[0],0);
 assert.ok(network.teacherDrive.every(v=>v===0));
});
test("PPO ensina a rede LIF por alvos motores sem acionar o PPO no lugar do corpo",()=>{
 const lif=fs.readFileSync(path.join(root,"src/rede_neuronal.js"),"utf8"),trainer=fs.readFileSync(path.join(root,"src/treinador_fisico.js"),"utf8"),main=fs.readFileSync(path.join(root,"src/main.js"),"utf8"),brain=fs.readFileSync(path.join(root,"src/cerebro_ia.js"),"utf8");
 assert.match(lif,/_stimulateTeacher\(actions\)/);assert.match(lif,/lastTeacherError/);assert.match(lif,/eligEdgeIdx/);
 assert.match(trainer,/this\.teachers=Array\.from/);assert.match(trainer,/teacherInterval=3/);assert.match(trainer,/env\.teacherDopamine\+=result\.dopamine/);assert.match(trainer,/teacher\.step\(states\[i\],this\.teacherInterval\/60,env\.teacherDopamine\/this\.teacherInterval,batch\.teacherActions\[i\]\)/);assert.match(trainer,/env\.step%this\.teacherInterval===0/);
 assert.match(main,/alpha<0\.001\?\(brain\.lastMean\|\|ppoActions\):null/);assert.match(brain,/teacherActions:means\.map/);assert.match(brain,/this\.lastMean=mu/);
});

test("loop integra sensores LIF, nervos, mistura PPO/LIF e controle de CPG",()=>{
  const main=fs.readFileSync(path.join(root,"src/main.js"),"utf8"),body=fs.readFileSync(path.join(root,"src/corpo_3d.js"),"utf8"),html=fs.readFileSync(path.join(root,"index.html"),"utf8");
  assert.match(main,/neuralNetwork\.step\(lastSensors,dt,dopamineDelta-fly\.boundaryContact\*\.25,alpha<0\.001\?\(brain\.lastMean\|\|ppoActions\):null\)/);
  assert.match(main,/nerves\.send\(neuralMotor,dt\)/);assert.match(main,/ppoActions\.map\(\(v,i\)=>v\*\(1-alpha\)\+nervousOutput\[i\]\*alpha\)/);
  assert.match(body,/cpgPhase/);assert.match(body,/cpgFrequency/);assert.doesNotMatch(body,/c\[5\]-c\[6\]/);
  for(const id of ["brain-blend","brain-blend-value","neuron-count","neuron-active","neuron-spikes","neuron-hz","physics-teacher-error"])assert.match(html,new RegExp('id="'+id+'"'));
});
test("comandos motores não geram impulsos de rotação ilimitados",()=>{
  const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D");
  const makeFly=()=>{
    const calls=[];let angular={x:0,y:0,z:0};
    const rb={
      rotation:()=>({x:0,y:0,z:0,w:1}),
      angvel:()=>angular,
      applyImpulse:(v)=>calls.push({type:"linear",v}),
      applyTorqueImpulse:(v)=>{calls.push({type:"torque",v});angular={x:v.x,y:v.y,z:v.z}},
      setAngvel:(v)=>{calls.push({type:"clamp",v});angular=v}
    };
    const fly=Object.create(Corpo3D.prototype);fly.rb=rb;fly.motor=new Float32Array(10);fly.fatigue=0;
    return {fly,calls,getAngular:()=>angular};
  };
  const a=makeFly(),b=makeFly(),commands=[1,1,1,-1,1,1,1,1,1,1];
  a.fly.apply(commands,1/60,{x:0,z:0});
  b.fly.apply(commands,1/30,{x:0,z:0});
  const ta=a.calls.find(x=>x.type==="torque").v;
  const tb=b.calls.find(x=>x.type==="torque").v;
  assert.ok(Math.hypot(ta.x,ta.y,ta.z)<.01);
  assert.ok(Math.abs(tb.y/ta.y-2)<1e-6);
  assert.ok(Math.abs(tb.x/ta.x-2)<1e-6);
});

test("comandos positivos das asas geram sustentação acima da gravidade",()=>{
  const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D");
  let impulse=null;
  const fly=Object.create(Corpo3D.prototype);fly.motor=new Float32Array(10);fly.fatigue=0;
  fly.rb={rotation:()=>({x:0,y:0,z:0,w:1}),angvel:()=>({x:0,y:0,z:0}),mass:()=>.03,applyImpulse:v=>{impulse=v},applyTorqueImpulse:()=>{},setAngvel:()=>{}};
  const action=new Array(10).fill(0);action[0]=.8;action[1]=.8;
  fly.apply(action,1/60,{x:0,z:0});
  assert.ok(impulse.y>.03*9.81/60,"wing lift must exceed gravity impulse at 80% command");
  assert.ok(impulse.z<0,"wing thrust must produce forward acceleration");
});
test("velocidade angular é limitada mesmo diante de rotação externa excessiva",()=>{
  const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D");
  let angular={x:20,y:-10,z:5},clamped=null;
  const fly=Object.create(Corpo3D.prototype);fly.motor=new Float32Array(10);fly.fatigue=0;
  fly.rb={
    rotation:()=>({x:0,y:0,z:0,w:1}),
    angvel:()=>angular,
    applyImpulse:()=>{},
    applyTorqueImpulse:()=>{},
    setAngvel:v=>{clamped=v;angular=v}
  };
  fly.apply(new Array(10).fill(0),1/60,{x:0,z:0});
  assert.ok(clamped);
  assert.ok(Math.hypot(clamped.x,clamped.y,clamped.z)<=2.2+1e-9);
});

test("leme e assimetria das asas produzem torque de orientação",()=>{
  const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D");
  const torques=[];const fly=Object.create(Corpo3D.prototype);fly.motor=new Float32Array(10);fly.fatigue=0;
  fly.rb={mass:()=>.03,rotation:()=>({x:0,y:0,z:0,w:1}),angvel:()=>({x:0,y:0,z:0}),applyImpulse:()=>{},applyTorqueImpulse:v=>torques.push(v),setAngvel:()=>{}};
  const action=new Array(10).fill(0);action[4]=1;fly.apply(action,1/60,{x:0,z:0});
  assert.ok(torques[0].y>0,"abdominal rudder must generate yaw torque");
});
test("pernas e probóscide não aplicam torque diretamente ao corpo",()=>{
  const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D");
  const torques=[];
  const fly=Object.create(Corpo3D.prototype);fly.motor=new Float32Array(10);fly.fatigue=0;
  fly.rb={
    translation:()=>({x:0,y:1,z:0}),rotation:()=>({x:0,y:0,z:0,w:1}),angvel:()=>({x:0,y:0,z:0}),
    applyImpulse:()=>{},applyTorqueImpulse:v=>torques.push(v),setAngvel:()=>{}
  };
  const commands=new Array(10).fill(0);commands[5]=1;commands[6]=-1;commands[7]=1;commands[8]=1;
  fly.apply(commands,1/60,{x:0,z:0});
  assert.equal(torques.length,1);
  assert.deepEqual([torques[0].x,torques[0].y,torques[0].z],[0,0,0]);
});


test("câmera é independente da mosca e oferece controles orbitais",()=>{const main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");const html=fs.readFileSync(path.join(root,"index.html"),"utf8");assert.match(main,/function updateCamera\(\)/);assert.match(main,/e\.button===2/);assert.match(main,/e\.shiftKey&&e\.ctrlKey/);assert.doesNotMatch(main,/camera\.position\.lerp/);for(const id of ["camera-mode","epoch-count","epoch-duration","epoch-progress","epoch-time","train"])assert.match(html,new RegExp('id="'+id+'"'))});
test("mosca é autônoma e nenhum comando do teclado altera sua física",()=>{const main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");assert.doesNotMatch(main,/ArrowUp|ArrowDown|ArrowLeft|ArrowRight|applyManualMovement|manualControl|keys\.add/);assert.match(main,/fly\.apply\(actions,dt,wind(?:,lastSensors)?\);world\.step\(\)/);assert.match(main,/e\.button===2/)});
test("treinamento por épocas preserva o cérebro e reinicia apenas o episódio",()=>{const main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");assert.match(main,/function finishTrainingEpoch\(\)/);assert.match(main,/while\(brain\.buffer\.length>=16\)brain\.train\(true\)/);assert.match(main,/else resetEpisode\(\)/);assert.match(main,/trainingEpoch>=trainingEpochs/)});


test("treinamento físico usa arenas Rapier, sensores e ações reais do corpo",()=>{const trainer=fs.readFileSync(path.join(root,"src/treinador_fisico.js"),"utf8");const main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");const html=fs.readFileSync(path.join(root,"index.html"),"utf8");assert.match(trainer,/new this\.R\.World/);assert.match(trainer,/env\.world\.step\(\)/);assert.match(trainer,/fly\.apply\(action,dt/);assert.match(trainer,/this\.brain\.actBatch\(states\)/);assert.match(trainer,/rememberTransition/);assert.match(trainer,/progress\*2/);assert.match(main,/new TreinadorFisico/);assert.match(main,/physics-teacher-error/);assert.match(main,/\$\("train"\)\.disabled=true/);assert.match(main,/fly\.apply\(actions,dt,wind(?:,lastSensors)?\)/);assert.match(html,/id="physics-train"/);assert.match(html,/id="physics-episodes"/)});
test("pré-treino sintético foi removido e inferência em lote alimenta PPO",()=>{const brain=fs.readFileSync(path.join(root,"src/cerebro_ia.js"),"utf8");assert.doesNotMatch(brain,/fastPretrain/);assert.match(brain,/actBatch\(states\)/);assert.match(brain,/rememberTransition\(sample,reward,nextState,terminal=false(?:,events=\[\](?:,trajectoryId=null)?)?\)/);assert.match(brain,/format:"drosophila-brain-v2"/)});


test("vida máxima da mosca é limitada a 120 segundos simulados",()=>{
 const main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
 assert.match(main,/MAX_LIFESPAN_SECONDS=120/);
 assert.match(main,/aliveTime>=MAX_LIFESPAN_SECONDS/);
});

test("amostra online preserva oldLogp exigido pelo PPO",()=>{const brain=fs.readFileSync(path.join(root,"src/cerebro_ia.js"),"utf8");assert.match(brain,/this\.last=\{state:sample\.state,action:sample\.action,oldLogp:sample\.oldLogp\}/);assert.doesNotMatch(brain,/this\.last=\{state:sample\.state,action:sample\.action,logp:/)});

test("obstáculos são percebidos, mas não acionam desvio motor programado",()=>{const body=fs.readFileSync(path.join(root,"src/corpo_3d.js"),"utf8");assert.match(body,/distances=\[forward,right\.clone\(\)\.negate\(\),right,up,up\.clone\(\)\.negate\(\),forward\.clone\(\)\.add\(right\)\.normalize\(\)\]/);assert.doesNotMatch(body,/obstacleAvoidance\*\(sensors\[1\]-sensors\[0\]\)/);});

test("genoma não corta asas durante busca de alimento ou descanso",()=>{
 const body=fs.readFileSync(path.join(root,"src/corpo_3d.js"),"utf8");
 assert.doesNotMatch(body,/c\[0\]=Math\.min\(c\[0\],\.12\)/);
 assert.doesNotMatch(body,/c\[1\]=Math\.min\(c\[1\],\.12\)/);
 assert.doesNotMatch(body,/seekFood|seekWater|restThreshold\)\{c\[0\]/);
 assert.match(body,/const lift=\(left\+right\)\*\.5/);
});
test("genoma altera propriedades físicas, mas preserva os comandos neurais das asas",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D",{
  window:{RAPIER:{}},
 });
 const fly=Object.create(Corpo3D.prototype),calls=[];
 fly.motor=new Float32Array(10);fly.fatigue=.8;fly.evolutionGenome={wingPower:.8,wingBalance:.5,wingFrequency:.7,fatigueResistance:.8,forwardThrust:.6,energyEfficiency:.7,rollStability:.5,pitchStability:.5,yawControl:.5,restThreshold:.1};fly.cpgFrequency=27;
 fly.T={Quaternion:class{constructor(x,y,z,w){Object.assign(this,{x,y,z,w})}},Euler:class{setFromQuaternion(){this.x=0;this.y=0;this.z=0;return this}}};
 fly.rb={translation:()=>({x:0,y:1,z:0}),linvel:()=>({x:0,y:0,z:0}),rotation:()=>({x:0,y:0,z:0,w:1}),mass:()=>.03,angvel:()=>({x:0,y:0,z:0}),applyImpulse:v=>calls.push(v),applyTorqueImpulse:()=>{},setAngvel:()=>{}};
 const actions=[.8,.75,0,0,0,0,0,0,0,0],sensors=new Array(21).fill(1);sensors[15]=.2;sensors[16]=.2;sensors[17]=.95;
 fly.apply(actions,1/60,{x:0,z:0},sensors);
 assert.ok(Math.abs(fly.motor[0]-.8)<1e-6);assert.ok(Math.abs(fly.motor[1]-.75)<1e-6);
 assert.ok(fly.appliedLift>0,"fadiga e busca não desligam as asas");
});
test("motores das pernas produzem locomoção apenas pela ação neural no solo",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D"),calls=[];
 const fly=Object.create(Corpo3D.prototype);fly.motor=new Float32Array(10);fly.fatigue=0;fly.evolutionGenome=null;
 fly.rb={translation:()=>({x:0,y:.19,z:0}),linvel:()=>({x:0,y:0,z:0}),rotation:()=>({x:0,y:0,z:0,w:1}),mass:()=>.03,angvel:()=>({x:0,y:0,z:0}),applyImpulse:v=>calls.push(v),applyTorqueImpulse:()=>{},setAngvel:()=>{}};
 const actions=new Array(10).fill(0);actions[5]=1;actions[6]=1;actions[7]=1;
 fly.apply(actions,1/60,{x:0,z:0});
 assert.ok(calls.some(v=>Math.abs(v.z)>.0001),"os comandos das pernas devem deslocar o corpo no solo");
});
test("detecção de parede usa posição pós-física, não exige velocidade residual",()=>{
 const main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
 const trainer=fs.readFileSync(path.join(root,"src/treinador_fisico.js"),"utf8");
 assert.match(main,/beforeVelocity=fly\.rb\.linvel\(\)/);
 assert.match(main,/wallPressure=Math\.max\(0,Math\.min\(1,\(maxHorizontal-4\.45\)\/.26\)\)/);
 assert.match(main,/maxHorizontal>=4\.68\?"colisao_parede"/);
 assert.doesNotMatch(main,/fly\.boundaryContact>\.65&&impactSpeed>1\.1/);
 assert.match(trainer,/maxHorizontal>=4\.68\?"colisao_parede"/);
 assert.doesNotMatch(trainer,/fly\.boundaryContact>\.65&&impactSpeed>1\.1/);
});
test("nova geração remove genoma e cooldowns herdados",()=>{
 const main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
 assert.match(main,/function startNextGeneration\(\)\{[^}]*fly\.clearEvolutionGenome\?\.\(\);evolutionGenomeApplied=null;eventCooldowns=Object\.create\(null\)/);
 assert.match(main,/evolutionTestActive=false;evolutionGenomeApplied=null;fly\.clearEvolutionGenome\?\.\(\)/);
});

test("PPO usa distribuição gaussiana limitada por tanh com correção de densidade",()=>{
 const brain=fs.readFileSync(path.join(root,"src/cerebro_ia.js"),"utf8");
 assert.match(brain,/Math\.tanh\(z\)/);
 assert.match(brain,/Math\.log\(1-action\[i\]\*action\[i\]\+1e-6\)/);
 assert.match(brain,/bounded\.add\(1\)\.log\(\)\.sub\(tf\.scalar\(1\)\.sub\(bounded\)\.log\(\)\)\.mul\(\.5\)/);
 assert.match(brain,/sub\(logJacobian\)/);
});
test("eventos negativos podem gerar modulação dopaminérgica negativa",()=>{
 const brain=fs.readFileSync(path.join(root,"src/cerebro_ia.js"),"utf8");
 assert.match(brain,/this\.dopamine=Math\.max\(-1,Math\.min\(1,this\.dopamine\+event\.outcome\*\.08\)\)/);
 assert.match(brain,/remember\(reward,nextState,terminal=false,events=\[\],trajectoryId=null\)/);
 const main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
 assert.match(main,/rewardResult\.events,"live:"\+liveTrajectory/);
});
test("otimização genética declara que seus resultados são heurísticos",()=>{
 const evolution=fs.readFileSync(path.join(root,"src/evolucao.js"),"utf8");
 const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
 assert.match(evolution,/evaluation:"heuristic-estimate-not-physics"/);
 assert.match(html,/MODELO MATEMÁTICO · NÃO FÍSICO/);
 assert.match(html,/não simulam a mosca, não ensinam navegação/);
});

test("recompensa o progresso sensorial e o afastamento de limites sem comandar a direção",()=>{
 const main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
 const trainer=fs.readFileSync(path.join(root,"src/treinador_fisico.js"),"utf8");
 assert.match(main,/resourceProgress=Math\.max\(-\.05,Math\.min\(\.05,\(resourceSignal-previousResourceSignal\)\*1\.5\)\)/);
 assert.match(main,/boundaryProgress=Math\.max\(-\.06,Math\.min\(\.06,\(previousBoundary-fly\.boundaryContact\)\*\.8\)\)/);
 assert.match(trainer,/previousBoundary-fly\.boundaryContact/);
 assert.doesNotMatch(main,/c\[4\]=Math\.max\(-1,Math\.min\(1,\(right-left\)/);
});

test("rolagem das asas atua no eixo longitudinal e arfagem no eixo transversal",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D");
 const make=()=>{const torques=[],fly=Object.create(Corpo3D.prototype);fly.motor=new Float32Array(10);fly.fatigue=0;fly.rb={rotation:()=>({x:0,y:0,z:0,w:1}),angvel:()=>({x:0,y:0,z:0}),mass:()=>.03,applyImpulse:()=>{},applyTorqueImpulse:v=>torques.push(v),setAngvel:()=>{}};return {fly,torques}};
 const roll=make(),pitch=make(),rollAction=new Array(10).fill(0),pitchAction=new Array(10).fill(0);
 rollAction[0]=1;rollAction[1]=0;pitchAction[2]=0;pitchAction[3]=1;
 roll.fly.apply(rollAction,1/60,{x:0,z:0});pitch.fly.apply(pitchAction,1/60,{x:0,z:0});
 assert.ok(roll.torques[0].z<0);assert.equal(roll.torques[0].x,0);
 assert.ok(pitch.torques[0].x>0);assert.equal(pitch.torques[0].z,0);
});


test("desconectar IA zera motores e congela todos os atuadores ativos",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D");
 const fly=Object.create(Corpo3D.prototype);fly.motor=new Float32Array(10).fill(.8);fly.motorConnection=true;fly.appliedLift=1;fly.cpgPhase=4;fly.fatigue=0;let impulses=0,torques=0;
 fly.rb={mass:()=>.03,rotation:()=>({x:0,y:0,z:0,w:1}),angvel:()=>({x:0,y:0,z:0}),applyImpulse:()=>impulses++,applyTorqueImpulse:()=>torques++,setLinvel:v=>fly.linearVelocity=v,setAngvel:v=>fly.angularVelocity=v};
 fly.setMotorConnection(false);fly.apply(new Array(10).fill(1),1/60,{x:0,z:0});
 assert.deepEqual(Array.from(fly.motor),new Array(10).fill(0));assert.equal(fly.appliedLift,0);assert.equal(fly.cpgPhase,4);assert.equal(impulses,0);assert.equal(torques,0);assert.equal(fly.linearVelocity.x,0);assert.equal(fly.linearVelocity.y,0);assert.equal(fly.linearVelocity.z,0);assert.equal(fly.angularVelocity.x,0);assert.equal(fly.angularVelocity.y,0);assert.equal(fly.angularVelocity.z,0);
});
test("descanso só recupera energia e fadiga quando explicitamente em repouso",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D");const fly=Object.create(Corpo3D.prototype);fly.energy=.1;fly.hydration=1;fly.fatigue=.9;fly.health=1;fly.appliedLift=0;fly.evolutionGenome=null;
 const moving=fly.metabolize(1,{grounded:true,resting:false});assert.ok(fly.energy<.1);assert.ok(fly.fatigue>.9);assert.equal(moving.needsRest,true);assert.equal(moving.resting,false);
 const resting=fly.metabolize(1,{grounded:true,resting:true});assert.ok(fly.energy>.1);assert.ok(fly.fatigue<.9);assert.equal(resting.resting,true);
});
test("descanso encerra apenas quando energia e fadiga chegam aos limites completos",()=>{
 const Corpo3D=loadClass("src/corpo_3d.js","Corpo3D");const fly=Object.create(Corpo3D.prototype);fly.energy=.99;fly.hydration=1;fly.fatigue=.01;fly.health=1;fly.appliedLift=0;fly.evolutionGenome=null;
 const result=fly.metabolize(1,{grounded:true,resting:true});assert.equal(fly.energy,1);assert.equal(fly.fatigue,0);assert.equal(result.resting,false);
});
test("velocidade 3D permanece em 1x ao concluir heurística e reiniciar após morte",()=>{
 const main=fs.readFileSync(path.join(root,"src/main.js"),"utf8");
 assert.doesNotMatch(main,/speed=20|value="20"/);
 assert.match(main,/function startNextGeneration\(\)\{speed=1;\$\("speed"\)\.value="1"/);
 assert.match(main,/function applyAndTestEvolution\(\)[\s\S]*?speed=1/);
 assert.match(main,/speed=1,aiConnected=false/);
 assert.match(main,/fly\.setMotorConnection\(aiConnected\)/);
});

test("interface usa o cliente remoto e não inicia física local",()=>{
  const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
  const remote=fs.readFileSync(path.join(root,"src/remote.js"),"utf8");
  assert.ok(html.includes('src="src/remote.js"'));
  assert.match(remote,/\/api\/simulation\/step/);
  assert.match(remote,/health\.simulationAuthority === "nebula"/);
  assert.doesNotMatch(remote,/RAPIER|tf\.train|world\.step/);
});
