import * as tf from "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/+esm";
import {MemoriaEventos} from "./memoria_eventos.js";
export const SENSOR_COUNT=21, MOTOR_COUNT=10;
export class CerebroIA{
 constructor(){this.ready=false;this.steps=0;this.totalReward=0;this.dopamine=0;this.buffer=[];this.rewardHistory=[];this.sigma=.6;this.actor=null;this.critic=null;this.optimizer=null;this.backend="cpu";this.eventMemory=new MemoriaEventos();}
 async init(){try{await tf.ready();try{await tf.setBackend("webgl");await tf.ready()}catch{}this.backend=tf.getBackend();this.actor=this.network(MOTOR_COUNT);this.critic=this.network(1);this.optimizer=tf.train.adam(.0003);this.ready=true;return this.backend}catch(e){console.error("TensorFlow.js:",e);throw e}}
 network(output){const m=tf.sequential();m.add(tf.layers.dense({inputShape:[SENSOR_COUNT],units:64,activation:"tanh",kernelInitializer:"glorotUniform"}));m.add(tf.layers.dense({units:64,activation:"tanh"}));m.add(tf.layers.dense({units:output,activation:output===1?"linear":"tanh"}));return m}
 normalize(s){return s.map((v,i)=>(i>=11&&i<=13)||(i>=18&&i<=20)?Math.max(-1,Math.min(1,v)):Math.max(0,Math.min(1,v)))}
 sampleAction(mu,state){
  const sigma=this.sigma;
  const latent=mu.map(v=>{const u=Math.max(1e-8,Math.random()),z=Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*Math.random());return v+z*sigma});
  const action=latent.map(z=>Math.max(-.999999,Math.min(.999999,Math.tanh(z))));
  const logp=latent.reduce((sum,z,i)=>sum-.5*Math.pow((z-mu[i])/sigma,2)-Math.log(sigma)-.91894-Math.log(1-action[i]*action[i]+1e-6),0);
  return {state,action,oldLogp:logp};
 }
 act(s){const state=this.normalize(s);const st=tf.tensor2d([state]);const mean=this.actor.predict(st);const mu=Array.from(mean.dataSync());st.dispose();mean.dispose();const sample=this.sampleAction(mu,state);this.lastMean=mu;this.last={state:sample.state,action:sample.action,oldLogp:sample.oldLogp};return sample.action}
 actBatch(states){
  if(!this.ready)throw new Error("Cérebro ainda não inicializado.");
  if(!Array.isArray(states)||states.length===0)throw new RangeError("Lote de estados vazio.");
  const normalized=states.map(s=>this.normalize(s));
  const input=tf.tensor2d(normalized),prediction=this.actor.predict(input),means=prediction.arraySync();
  input.dispose();prediction.dispose();
  const samples=means.map((mu,i)=>this.sampleAction(mu,normalized[i]));
  return {actions:samples.map(s=>s.action),teacherActions:means.map(mu=>mu.map(v=>Math.max(-1,Math.min(1,v)))),samples};
 }
 rememberTransition(sample,reward,nextState,terminal=false,events=[],trajectoryId=null){
  if(!sample)return;
  const transition={state:sample.state,action:sample.action,oldLogp:sample.oldLogp,reward:Math.max(-3,Math.min(3,reward)),next:this.normalize(nextState),terminal,events:[],trajectoryId};this.buffer.push(transition);
  for(const item of events){if(!item?.type)continue;const event=this.eventMemory.record(item.type,{state:sample.state,action:sample.action,outcome:item.outcome,severity:item.severity,step:this.steps,details:item.details,trajectoryId});this.dopamine=Math.max(-1,Math.min(1,this.dopamine+event.outcome*.08));this.eventMemory.assignCredit(this.buffer,event)}
  this.totalReward+=reward;
  this.dopamine=Math.max(-1,Math.min(1,this.dopamine+Math.max(-.08,Math.min(.08,reward*.025))-.001));
 }
 remember(reward,nextState,terminal=false,events=[],trajectoryId=null){
  if(!this.last)return;
  this.rememberTransition(this.last,reward,nextState,terminal,events,trajectoryId);
  this.last=null;
  if(this.buffer.length>=32)this.train();
 }
 train(){if(!this.ready||this.buffer.length<16)return false;const batch=this.buffer.splice(0,Math.min(64,this.buffer.length));const states=tf.tensor2d(batch.map(x=>x.state)),actions=tf.tensor2d(batch.map(x=>x.action)),old=tf.tensor1d(batch.map(x=>x.oldLogp));const rewards=batch.map(x=>x.reward);const next=tf.tensor2d(batch.map(x=>x.next));const values=this.critic.predict(states).reshape([-1]);const nextValues=this.critic.predict(next).reshape([-1]);const v=Array.from(values.dataSync()),nv=Array.from(nextValues.dataSync());const returns=rewards.map((reward,i)=>reward+(batch[i].terminal?0:.97*nv[i]));const adv=returns.map((r,i)=>r-v[i]);const mean=adv.reduce((a,b)=>a+b,0)/adv.length;const variance=adv.reduce((a,b)=>a+(b-mean)**2,0)/adv.length;const advantages=tf.tensor1d(adv.map(x=>(x-mean)/(Math.sqrt(variance)+1e-6)));const target=tf.tensor2d(returns,[returns.length,1]);const sigma=this.sigma,clip=.2;
 const vars=[...this.actor.trainableWeights.map(w=>w.val),...this.critic.trainableWeights.map(w=>w.val)];
 this.optimizer.minimize(()=>tf.tidy(()=>{const mu=this.actor.apply(states),bounded=actions.clipByValue(-.999999,.999999),latent=bounded.add(1).log().sub(tf.scalar(1).sub(bounded).log()).mul(.5),logJacobian=tf.scalar(1).sub(bounded.square()).add(1e-6).log().sum(1),diff=latent.sub(mu);const logp=diff.square().sum(1).mul(-.5/(sigma*sigma)).sub(MOTOR_COUNT*(Math.log(sigma)+.91894)).sub(logJacobian);const ratio=logp.sub(old).exp();const clipped=ratio.clipByValue(1-clip,1+clip);const policy=tf.minimum(ratio.mul(advantages),clipped.mul(advantages)).mean().neg();const valueLoss=this.critic.apply(states).sub(target).square().mean().mul(.5);return policy.add(valueLoss)}),false,vars);
 this.steps++;this.rewardHistory.push(rewards.reduce((a,b)=>a+b,0)/rewards.length);if(this.rewardHistory.length>120)this.rewardHistory.shift();this.sigma=Math.max(.12,this.sigma*.999);tf.dispose([states,actions,old,next,values,nextValues,advantages,target]);return true}

 getEventStats(){return this.eventMemory.getStats()}
 exportState(){return {format:"drosophila-brain-v2",algorithm:"PPO-physical",sensorCount:SENSOR_COUNT,motorCount:MOTOR_COUNT,steps:this.steps,totalReward:this.totalReward,dopamine:this.dopamine,sigma:this.sigma,eventMemory:this.eventMemory.exportState(),actor:this.actor.getWeights().map(t=>({shape:t.shape,data:Array.from(t.dataSync())})),critic:this.critic.getWeights().map(t=>({shape:t.shape,data:Array.from(t.dataSync())})),rewardHistory:this.rewardHistory}}
 async importState(data){if(data.format!=="drosophila-brain-v2"||data.sensorCount!==SENSOR_COUNT||data.motorCount!==MOTOR_COUNT)throw new Error("Arquivo de cérebro incompatível.");const load=(items)=>items.map(x=>tf.tensor(x.data,x.shape));this.actor.setWeights(load(data.actor));this.critic.setWeights(load(data.critic));this.steps=data.steps||0;this.totalReward=data.totalReward||0;this.dopamine=data.dopamine||0;this.sigma=data.sigma||.6;this.rewardHistory=data.rewardHistory||[];if(data.eventMemory)this.eventMemory.importState(data.eventMemory)}
 dispose(){this.actor?.dispose();this.critic?.dispose();this.optimizer?.dispose()}
}