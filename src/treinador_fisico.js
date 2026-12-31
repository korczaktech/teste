import {Corpo3D} from "./corpo_3d.js";
import {RedeNeuronal} from "./rede_neuronal.js";

export class TreinadorFisico{
 constructor({RAPIER,THREE,brain,lifNetwork=null,parallel=4,episodeSteps=240,episodes=12,teacherInterval=3}){
  if(!RAPIER||!THREE||!brain)throw new Error("Treinador exige Rapier, Three.js e cérebro.");
  this.R=RAPIER;this.THREE=THREE;this.brain=brain;
  this.parallel=Math.max(1,Math.min(8,Math.floor(parallel)));
  this.episodeSteps=Math.max(60,Math.floor(episodeSteps));
  this.episodesPerEnv=Math.max(1,Math.floor(episodes));
  this.teacherInterval=Math.max(1,Math.min(3,Math.floor(teacherInterval)||3));
  this.targetEpisodes=this.parallel*this.episodesPerEnv;
  this.completedEpisodes=0;this.samples=0;this.updates=0;this.rewardTotal=0;
  this.episodeRewards=[];this.done=false;this.merged=false;
  this.envs=Array.from({length:this.parallel},(_,i)=>this.createEnvironment(i));
  this.teachers=Array.from({length:this.parallel},()=>new RedeNeuronal({seed:0xD2050}));
  if(lifNetwork){
   for(const teacher of this.teachers){
    if(lifNetwork.synapseWeight?.length!==teacher.synapseWeight.length||!teacher.colIdx.every((target,index)=>target===lifNetwork.colIdx[index]))throw new Error("A rede LIF herdada possui topologia incompatível.");
    teacher.synapseWeight.set(lifNetwork.synapseWeight);
   }
  }
  this.teacherError=0;this.teacherSamples=0;
 }
 random(env){env.seed=(Math.imul(env.seed,1664525)+1013904223)>>>0;return env.seed/4294967296}
 createEnvironment(index){
  const world=new this.R.World({x:0,y:-9.81,z:0});world.timestep=1/60;
  const ground=world.createRigidBody(this.R.RigidBodyDesc.fixed().setTranslation(0,-.12,0));
  world.createCollider(this.R.ColliderDesc.cuboid(5,.12,5).setFriction(.9),ground);
  const walls=[[0,1.5,-5,5,1.5,.1],[0,1.5,5,5,1.5,.1],[-5,1.5,0,.1,1.5,5],[5,1.5,0,.1,1.5,5],[0,3,0,5,.1,5]];
  for(const [x,y,z,hx,hy,hz] of walls){
   const wall=world.createRigidBody(this.R.RigidBodyDesc.fixed().setTranslation(x,y,z));
   world.createCollider(this.R.ColliderDesc.cuboid(hx,hy,hz),wall);
  }
  const fly=Object.create(Corpo3D.prototype);
  Object.assign(fly,{T:this.THREE,motor:new Float32Array(10),energy:1,hydration:1,fatigue:0,health:1,contact:0,boundaryContact:0,appliedLift:0,collisions:0,lastCollision:0,cpgPhase:0,cpgFrequency:24});
  const desc=this.R.RigidBodyDesc.dynamic().setTranslation(0,1,0).setLinearDamping(.45).setAngularDamping(4.5).enabledRotations(true,true,true).setCcdEnabled(true);
  fly.rb=world.createRigidBody(desc);
  fly.collider=world.createCollider(this.R.ColliderDesc.ball(.19).setDensity(1.1).setFriction(.7).setRestitution(.12),fly.rb);
  const env={index,world,fly,seed:(0x91e10da5+index*7919)>>>0,step:0,completed:0,active:true,episodeReward:0,target:null,previousDistance:0,currentState:null,teacherDopamine:0};
  this.resetEnvironment(env);return env;
 }
 randomTarget(env){return {x:this.random(env)*6-3,z:this.random(env)*6-3,type:this.random(env)<.5?"food":"water"}}
 distance(env){const p=env.fly.rb.translation();return Math.hypot(p.x-env.target.x,p.z-env.target.z)}
 resetEnvironment(env){
  env.fly.rb.setTranslation({x:0,y:1,z:0},true);env.fly.rb.setLinvel({x:0,y:0,z:0},true);env.fly.rb.setAngvel({x:0,y:0,z:0},true);
  env.fly.resetMetabolism();env.fly.lastCollision=0;env.fly.cpgPhase=0;
  env.step=0;env.trajectoryId=env.index+":"+env.completed;env.eventCooldowns=Object.create(null);env.episodeReward=0;env.target=this.randomTarget(env);env.previousDistance=this.distance(env);env.teacherDopamine=0;env.currentState=this.sensors(env);
 }
 concentration(x,z,target){return Math.exp(-Math.hypot(x-target.x,z-target.z)/1.8)}
 sensors(env){
  const fly=env.fly,p=fly.rb.translation(),q=fly.rb.rotation(),rotation=new this.THREE.Quaternion(q.x,q.y,q.z,q.w);
  const forward=new this.THREE.Vector3(0,0,-1).applyQuaternion(rotation),right=new this.THREE.Vector3(1,0,0).applyQuaternion(rotation);
  const odor=side=>this.concentration(p.x+forward.x*.22+right.x*side*.12,p.z+forward.z*.22+right.z*side*.12,env.target);
  const water=side=>env.target.type==="water"?this.concentration(p.x+side*.12,p.z,env.target):0;
  const rayDistance=(origin,dir)=>{const ray=new this.R.Ray(origin,dir);const hit=env.world.castRay(ray,4,true,undefined,undefined,fly.collider,fly.rb);return hit?hit.timeOfImpact:4};
  fly.contact=p.y<=.25?1:0;
  return fly.sensors(rayDistance,0,odor,water);
 }
 stepEnvironment(env,action){
  const dt=1/60,fly=env.fly,oldDistance=this.distance(env),previousTarget=env.target,previousBoundary=fly.boundaryContact,before=fly.rb.linvel();
  fly.apply(action,dt,{x:0,z:0});env.world.step();
  const p=fly.rb.translation(),v=fly.rb.linvel(),impactSpeed=Math.hypot(v.x-before.x,v.y-before.y,v.z-before.z);
  fly.contact=p.y<=.25?1:0;
  const nextState=this.sensors(env),newDistance=this.distance(env),progress=Math.max(-.2,Math.min(.2,oldDistance-newDistance));
  const reached=newDistance<.34&&p.y<.48,elapsed=env.step*dt,maxHorizontal=Math.max(Math.abs(p.x),Math.abs(p.z));
  const wallPressure=Math.max(0,Math.min(1,(maxHorizontal-4.45)/.26)),ceilingPressure=Math.max(0,Math.min(1,(p.y-2.55)/.17)),boundaryPressure=Math.max(wallPressure,ceilingPressure);
  const events=[],emitEvent=(type,outcome,severity,details,cooldown=.8)=>{if(elapsed-(env.eventCooldowns[type]??-Infinity)<cooldown)return;env.eventCooldowns[type]=elapsed;events.push({type,outcome,severity,details})};
  const collisionImpact=boundaryPressure>.65?impactSpeed:0;
  const wasFatigue=fly.fatigue,metabolism=fly.metabolize(dt,{
   grounded:p.y<=.36,
   food:reached&&previousTarget.type==="food",
   water:reached&&previousTarget.type==="water",
   impact:collisionImpact,
   threat:0
  });
  if(reached)emitEvent(previousTarget.type==="food"?"alimentacao":"hidratacao",1,1,{alvo:previousTarget.type},.5);
  if(p.y<=.36&&fly.fatigue<wasFatigue)emitEvent("descanso",.35,Math.min(1,wasFatigue-fly.fatigue),{fadiga:fly.fatigue},2);
  if(wallPressure>.65)emitEvent(maxHorizontal>=4.68?"colisao_parede":"parede_proxima",maxHorizontal>=4.68?-1:-.3,wallPressure,{pressao:wallPressure,posicao:{x:p.x,y:p.y,z:p.z},velocidade:{x:v.x,y:v.y,z:v.z}},maxHorizontal>=4.68?1.2:.8);
  if(ceilingPressure>.65)emitEvent(p.y>=2.72?"colisao_teto":"teto_proximo",p.y>=2.72?-1:-.3,ceilingPressure,{pressao:ceilingPressure,altura:p.y},1.2);
  let reward=progress*2+.015-Math.abs(p.y-1.15)*.025;
  reward-=Math.abs(v.y)*.0015;reward+=Math.min(.012,Math.hypot(v.x,v.z)*.002);
  reward+=metabolism.reward;reward-=metabolism.energyCost*90+metabolism.waterCost*70;
  reward-=Math.max(0,.3-fly.energy)*.04+Math.max(0,.3-fly.hydration)*.04;
  reward-=Math.max(fly.boundaryContact,boundaryPressure)*.35;
  reward+=Math.max(-.06,Math.min(.06,(previousBoundary-fly.boundaryContact)*.8));
  if(boundaryPressure>.65&&Math.hypot(v.x,v.z)<.08)reward-=.04;
  const out=maxHorizontal>4.82||p.y<.12||p.y>2.85;
  if(out)reward-=1.5;
  if(reached)env.target=this.randomTarget(env);
  if(metabolism.dead||out)emitEvent("morte",-1,1,{saidaDaArena:out},120);
  const finalState=this.sensors(env);
  env.step++;env.episodeReward+=reward;env.previousDistance=this.distance(env);
  const eventSignal=events.reduce((sum,event)=>sum+event.outcome*event.severity*.08,0),dopamine=Math.max(-1,Math.min(1,metabolism.dopamine+reward*.12-boundaryPressure*.2-(out?.25:0)+eventSignal));
  return {reward,dopamine,terminal:out||metabolism.dead||env.step>=this.episodeSteps,nextState:finalState,events};
 }
 stepChunk(maxTicks=4){
  if(this.done)return {ticks:0,samples:0,updates:0,done:true};
  let ticks=0,samples=0,updates=0;
  for(;ticks<maxTicks&&!this.done;ticks++){
   const active=this.envs.filter(env=>env.active);
   if(!active.length){this.done=true;break}
   const states=active.map(env=>env.currentState),batch=this.brain.actBatch(states);
   for(let i=0;i<active.length;i++){
    const env=active[i],teacher=this.teachers[env.index],result=this.stepEnvironment(env,batch.actions[i]);
    env.currentState=result.nextState;env.teacherDopamine+=result.dopamine;
    if(env.step%this.teacherInterval===0){teacher.step(states[i],this.teacherInterval/60,env.teacherDopamine/this.teacherInterval,batch.teacherActions[i]);env.teacherDopamine=0;this.teacherSamples++;this.teacherError+=teacher.lastTeacherError;}
    this.brain.rememberTransition(batch.samples[i],result.reward,result.nextState,result.terminal,result.events,env.trajectoryId);
    this.samples++;samples++;this.rewardTotal+=result.reward;
    if(result.terminal){
     this.completedEpisodes++;this.episodeRewards.push(env.episodeReward);
     if(this.episodeRewards.length>40)this.episodeRewards.shift();
     env.completed++;if(env.completed>=this.episodesPerEnv)env.active=false;else this.resetEnvironment(env);
    }
   }
   if(this.brain.buffer.length>=256)while(this.brain.buffer.length>=64){if(this.brain.train())this.updates++;else break}
   if(this.completedEpisodes>=this.targetEpisodes)this.done=true;
  }
  if(this.done)while(this.brain.buffer.length>=16){if(this.brain.train())this.updates++;else break}
  return {ticks,samples,updates,done:this.done};
 }
 mergeTeachersInto(network){
  if(this.merged||!network||typeof network.mergeSynapses!=="function")return 0;
  const changed=network.mergeSynapses(this.teachers);this.merged=true;return changed;
 }
 getProgress(){
  const mean=this.episodeRewards.length?this.episodeRewards.reduce((a,b)=>a+b,0)/this.episodeRewards.length:0;
  const teacherUpdates=this.teachers.reduce((sum,teacher)=>sum+teacher.synapsesModified,0);
  return {completedEpisodes:this.completedEpisodes,targetEpisodes:this.targetEpisodes,samples:this.samples,updates:this.updates,meanEpisodeReward:mean,teacherError:this.teacherSamples?this.teacherError/this.teacherSamples:0,teacherSamples:this.teacherSamples,teacherSynapseUpdates:teacherUpdates,done:this.done};
 }
 dispose(){for(const env of this.envs){try{env.world.free()}catch{}}this.teachers.length=0;}
}
