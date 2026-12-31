import {Corpo3D} from "./corpo_3d.js";
import {RedeNeuronal} from "./rede_neuronal.js";
export class TreinadorFisico{
 constructor({RAPIER,THREE,brain,parallel=4,episodeSteps=240,episodes=12}){
  if(!RAPIER||!THREE||!brain)throw new Error("Treinador exige Rapier, Three.js e cérebro.");
  this.R=RAPIER;this.THREE=THREE;this.brain=brain;this.parallel=Math.max(1,Math.min(8,Math.floor(parallel)));
  this.episodeSteps=Math.max(60,Math.floor(episodeSteps));this.episodesPerEnv=Math.max(1,Math.floor(episodes));
  this.targetEpisodes=this.parallel*this.episodesPerEnv;this.completedEpisodes=0;this.samples=0;this.updates=0;this.rewardTotal=0;this.episodeRewards=[];this.done=false;
  this.envs=Array.from({length:this.parallel},(_,i)=>this.createEnvironment(i));
  this.teachers=Array.from({length:this.parallel},(_,i)=>new RedeNeuronal({seed:(0xD2050+i*104729)>>>0}));
  this.teacherError=0;this.teacherSamples=0;
 }
 random(env){env.seed=(Math.imul(env.seed,1664525)+1013904223)>>>0;return env.seed/4294967296}
 createEnvironment(index){
  const world=new this.R.World({x:0,y:-9.81,z:0});world.timestep=1/60;
  const ground=world.createRigidBody(this.R.RigidBodyDesc.fixed().setTranslation(0,-.12,0));
  world.createCollider(this.R.ColliderDesc.cuboid(5,.12,5).setFriction(.9),ground);
  const walls=[[0,1.5,-5,5,1.5,.1],[0,1.5,5,5,1.5,.1],[-5,1.5,0,.1,1.5,5],[5,1.5,0,.1,1.5,5],[0,3,0,5,.1,5]];
  for(const [x,y,z,hx,hy,hz] of walls){const wall=world.createRigidBody(this.R.RigidBodyDesc.fixed().setTranslation(x,y,z));world.createCollider(this.R.ColliderDesc.cuboid(hx,hy,hz),wall)}
  const fly=Object.create(Corpo3D.prototype);fly.T=this.THREE;fly.motor=new Float32Array(10);fly.energy=1;fly.hydration=1;fly.fatigue=0;fly.contact=0;fly.collisions=0;
  const desc=this.R.RigidBodyDesc.dynamic().setTranslation(0,1,0).setLinearDamping(.45).setAngularDamping(4.5).enabledRotations(true,true,true).setCcdEnabled(true);
  fly.rb=world.createRigidBody(desc);fly.collider=world.createCollider(this.R.ColliderDesc.ball(.19).setDensity(1.1).setFriction(.7).setRestitution(.12),fly.rb);
  const env={index,world,fly,seed:(0x91e10da5+index*7919)>>>0,step:0,completed:0,active:true,episodeReward:0,target:null,previousDistance:0};
  this.resetEnvironment(env);return env;
 }
 randomTarget(env){return {x:this.random(env)*6-3,z:this.random(env)*6-3,type:this.random(env)<.5?"food":"water"}}
 distance(env){const p=env.fly.rb.translation();return Math.hypot(p.x-env.target.x,p.z-env.target.z)}
 resetEnvironment(env){
  env.fly.rb.setTranslation({x:0,y:1,z:0},true);env.fly.rb.setLinvel({x:0,y:0,z:0},true);env.fly.rb.setAngvel({x:0,y:0,z:0},true);
  env.fly.energy=1;env.fly.hydration=1;env.fly.fatigue=0;env.fly.contact=0;env.fly.motor.fill(0);
  env.step=0;env.episodeReward=0;env.target=this.randomTarget(env);env.previousDistance=this.distance(env);
 }
 concentration(x,z,target){return Math.exp(-Math.hypot(x-target.x,z-target.z)/1.8)}
 sensors(env){
  const fly=env.fly,p=fly.rb.translation(),q=fly.rb.rotation(),rotation=new this.THREE.Quaternion(q.x,q.y,q.z,q.w);
  const forward=new this.THREE.Vector3(0,0,-1).applyQuaternion(rotation),right=new this.THREE.Vector3(1,0,0).applyQuaternion(rotation);
  const odor=side=>this.concentration(p.x+forward.x*.22+right.x*side*.12,p.z+forward.z*.22+right.z*side*.12,env.target);
  const water=side=>env.target.type==="water"?this.concentration(p.x+side*.12,p.z,env.target):0;
  const rayDistance=(origin,dir)=>{const ray=new this.R.Ray(origin,dir);const hit=env.world.castRay(ray,4,true,undefined,undefined,fly.collider,fly.rb);return hit?hit.timeOfImpact:4};
  fly.contact=p.y<=.25?1:0;return fly.sensors(rayDistance,0,odor,water);
 }
 stepEnvironment(env,action){
  const dt=1/60,fly=env.fly,oldDistance=this.distance(env);
  fly.apply(action,dt,{x:0,z:0});env.world.step();
  const p=fly.rb.translation(),v=fly.rb.linvel();fly.contact=p.y<=.25?1:0;
  const newDistance=this.distance(env),progress=Math.max(-.2,Math.min(.2,oldDistance-newDistance));
  let reward=progress*2+.015-Math.abs(p.y-1.15)*.025;
  reward-=Math.abs(v.y)*.0015;reward+=Math.min(.012,Math.hypot(v.x,v.z)*.002);
  const cost=(Math.abs(action[0])+Math.abs(action[1]))*.0008;fly.energy=Math.max(0,fly.energy-cost);fly.hydration=Math.max(0,fly.hydration-.0001);reward-=cost*2;
  if(newDistance<.34&&p.y<.48){reward+=3;fly.energy=Math.min(1,fly.energy+.35);fly.hydration=Math.min(1,fly.hydration+.25);env.target=this.randomTarget(env)}
  const out=Math.abs(p.x)>4.72||Math.abs(p.z)>4.72||p.y<.12||p.y>2.85;if(out)reward-=1;
  env.step++;env.episodeReward+=reward;env.previousDistance=this.distance(env);
  return {reward,terminal:out||fly.energy<=.05||env.step>=this.episodeSteps};
 }
 stepChunk(maxTicks=4){
  if(this.done)return {ticks:0,samples:0,updates:0,done:true};
  let ticks=0,samples=0,updates=0;
  for(;ticks<maxTicks&&!this.done;ticks++){
   const active=this.envs.filter(e=>e.active);if(!active.length){this.done=true;break}
   const states=active.map(e=>this.sensors(e)),batch=this.brain.actBatch(states);
   for(let i=0;i<active.length;i++){
    const env=active[i],teacher=this.teachers[env.index];teacher.step(states[i],1/60,0,batch.actions[i]);const result=this.stepEnvironment(env,batch.actions[i]),next=this.sensors(env);
    this.brain.rememberTransition(batch.samples[i],result.reward,next,result.terminal);this.samples++;samples++;this.rewardTotal+=result.reward;const error=batch.actions[i].reduce((sum,value,j)=>sum+Math.abs(value-teacher.output[j]),0)/10;this.teacherError+=error;this.teacherSamples++;
    if(result.terminal){this.completedEpisodes++;this.episodeRewards.push(env.episodeReward);if(this.episodeRewards.length>40)this.episodeRewards.shift();env.completed++;if(env.completed>=this.episodesPerEnv)env.active=false;else this.resetEnvironment(env)}
   }
   if(this.brain.buffer.length>=256)while(this.brain.buffer.length>=64){if(this.brain.train())this.updates++;else break}
   if(this.completedEpisodes>=this.targetEpisodes)this.done=true;
  }
  if(this.done)while(this.brain.buffer.length>=16){if(this.brain.train())this.updates++;else break}
  return {ticks,samples,updates,done:this.done};
 }
 getProgress(){const mean=this.episodeRewards.length?this.episodeRewards.reduce((a,b)=>a+b,0)/this.episodeRewards.length:0;return {completedEpisodes:this.completedEpisodes,targetEpisodes:this.targetEpisodes,samples:this.samples,updates:this.updates,meanEpisodeReward:mean,teacherError:this.teacherSamples?this.teacherError/this.teacherSamples:0,teacherSamples:this.teacherSamples,done:this.done}}
 dispose(){for(const env of this.envs){try{env.world.free()}catch{}}this.teachers.length=0;}
}