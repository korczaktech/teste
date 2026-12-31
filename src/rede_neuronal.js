export const NEURON_COUNT=150_000;
export const MOTOR_COUNT=10;
export const RESTING_MV=-70;
export const THRESHOLD_MV=-55;
export const SPIKE_MV=30;
export const REFRACTORY_MS=2;
const CHANNELS=10,LANES=2,INPUT_PER_LANE=64,OUTPUT_PER_LANE=64;
const FANOUT=8,INPUT_SIZE=CHANNELS*LANES*INPUT_PER_LANE;
const OUTPUT_SIZE=CHANNELS*LANES*OUTPUT_PER_LANE;
const OUTPUT_START=NEURON_COUNT-OUTPUT_SIZE;
const EDGE_COUNT=OUTPUT_START*FANOUT;
const HIDDEN_LAYER_SIZE=(NEURON_COUNT-INPUT_SIZE-OUTPUT_SIZE)/4;
const GROUPS=CHANNELS*LANES,GROUP_SIZE=HIDDEN_LAYER_SIZE/GROUPS;
const TRACE_TAU_STEPS=6,TRACE_LIMIT=100_000,ACTIVE_TARGETS=64;
if(!Number.isInteger(HIDDEN_LAYER_SIZE)||!Number.isInteger(GROUP_SIZE))throw new Error("Topologia neuronal inválida.");

export class RedeNeuronal{
 constructor({seed=0xD2050,fanout=FANOUT,learningRate=.025}={}){
  if(fanout!==FANOUT)throw new RangeError("Esta topologia exige fanout 8.");
  this.count=NEURON_COUNT;this.fanout=fanout;this.learningRate=learningRate;
  this.membrane=new Float32Array(NEURON_COUNT);this.refractory=new Float32Array(NEURON_COUNT);
  this.inhibitory=new Uint8Array(NEURON_COUNT);this.neuronSign=new Int8Array(NEURON_COUNT);
  this.rowPtr=new Uint32Array(NEURON_COUNT+1);this.colIdx=new Uint32Array(EDGE_COUNT);this.synapseWeight=new Uint8Array(EDGE_COUNT);
  this.inputCurrent=new Float32Array(NEURON_COUNT);this.synapticInput=new Float32Array(NEURON_COUNT);this.nextSynapticInput=new Float32Array(NEURON_COUNT);
  this.spikeCounts=new Uint32Array(CHANNELS*LANES);this.teacherDrive=new Uint8Array(OUTPUT_SIZE);this.motorTrace=new Float32Array(CHANNELS*LANES);this.output=new Float32Array(MOTOR_COUNT);
  this.postTrace=new Float32Array(NEURON_COUNT);this.traceStep=new Uint32Array(NEURON_COUNT);this.lastSpikeStep=new Uint32Array(NEURON_COUNT);
  this.eligEdgeIdx=new Uint32Array(TRACE_LIMIT);this.eligValue=new Float32Array(TRACE_LIMIT);this.eligStep=new Uint32Array(TRACE_LIMIT);
  this.eligibilityHead=0;this.eligibilityCount=0;
  this.activeList=new Int32Array(NEURON_COUNT);this.nextActiveList=new Int32Array(NEURON_COUNT);
  this.activeMask=new Uint8Array(NEURON_COUNT);this.nextActiveMask=new Uint8Array(NEURON_COUNT);
  this.sensorCommands=new Float32Array(CHANNELS);
  this.activeCount=0;this.nextActiveCount=0;this.totalSpikes=0;this.lastSpikes=0;this.lastTeacherError=0;this.synapsesModified=0;this.elapsed=0;this.steps=0;this.maxFiringRateHz=0;
  this._build(seed>>>0);this.membrane.fill(RESTING_MV);
 }
 _build(seed){
  let state=seed||1;const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296};
  const layerStarts=[INPUT_SIZE,INPUT_SIZE+HIDDEN_LAYER_SIZE,INPUT_SIZE+2*HIDDEN_LAYER_SIZE,INPUT_SIZE+3*HIDDEN_LAYER_SIZE,OUTPUT_START];
  for(let layer=0;layer<4;layer++){const start=layerStarts[layer];for(let group=0;group<GROUPS;group++){const base=start+group*GROUP_SIZE;for(let j=0;j<GROUP_SIZE;j++)this.inhibitory[base+j]=(j%5===0)?1:0}}
  for(let i=0;i<NEURON_COUNT;i++)this.neuronSign[i]=this.inhibitory[i]?-1:1;
  for(let source=0;source<OUTPUT_START;source++){
   this.rowPtr[source]=source*FANOUT;
   const layer=source<INPUT_SIZE?-1:Math.floor((source-INPUT_SIZE)/HIDDEN_LAYER_SIZE);
   let group,groupStart,nextStart,nextSize;
   if(layer===-1){group=Math.floor(source/INPUT_PER_LANE);groupStart=group*INPUT_PER_LANE;nextStart=layerStarts[0]+group*GROUP_SIZE;nextSize=GROUP_SIZE}
   else{const start=layerStarts[layer],within=source-start;group=Math.floor(within/GROUP_SIZE);groupStart=start+group*GROUP_SIZE;nextStart=layerStarts[layer+1]+group*(layer===3?OUTPUT_PER_LANE:GROUP_SIZE);nextSize=layer===3?OUTPUT_PER_LANE:GROUP_SIZE}
   const targetCount=Math.min(ACTIVE_TARGETS,nextSize);
   for(let k=0;k<FANOUT;k++){const edge=source*FANOUT+k;let target;if(layer===-1&&k>=3&&k<6)target=OUTPUT_START+group*OUTPUT_PER_LANE+Math.floor(random()*OUTPUT_PER_LANE);else if(k<6)target=nextStart+Math.floor(random()*targetCount);else target=groupStart+Math.floor(random()*(layer===-1?INPUT_PER_LANE:GROUP_SIZE));this.colIdx[edge]=target;this.synapseWeight[edge]=180}
  }
  for(let source=OUTPUT_START;source<NEURON_COUNT;source++)this.rowPtr[source]=EDGE_COUNT;
  this.rowPtr[NEURON_COUNT]=EDGE_COUNT;
 }
 _activate(index){if(index<0||index>=NEURON_COUNT||this.activeMask[index])return;this.activeMask[index]=1;this.activeList[this.activeCount++]=index}
 _queueNext(index){if(index<0||index>=NEURON_COUNT||this.nextActiveMask[index])return;this.nextActiveMask[index]=1;this.nextActiveList[this.nextActiveCount++]=index}
 _refreshTrace(index,step){const elapsed=step-this.traceStep[index];if(elapsed>0){this.postTrace[index]*=Math.exp(-elapsed/TRACE_TAU_STEPS);this.traceStep[index]=step}}
 _encodeSensors(s){
  if(!s||s.length!==21)throw new RangeError("A rede LIF exige exatamente 21 sensores.");
  const c=this.sensorCommands;
  c[0]=s[1]-s[0];c[1]=s[3]-s[2];c[2]=Math.max(-1,Math.min(1,(s[7]-.5)*2-Math.max(0,Math.min(1,s[14]))*1.5));c[3]=s[10];c[4]=s[11];c[5]=s[12];c[6]=s[13];c[7]=s[18];c[8]=s[20];c[9]=s[15]+s[16]-1;
  for(let i=0;i<CHANNELS;i++)c[i]=Math.max(-1,Math.min(1,Number(c[i])||0));
  return c;
 }
 _stimulateLane(group,value,scale=1){
  const amplitude=Math.abs(value)*scale;if(amplitude<.025)return;
  const start=group*INPUT_PER_LANE;
  for(let j=0;j<INPUT_PER_LANE;j++){const i=start+j;this._activate(i);this.inputCurrent[i]=amplitude}
 }
 stimulate(sensors){
  const c=this._encodeSensors(sensors);
  for(let channel=0;channel<CHANNELS;channel++)this._stimulateLane(channel*LANES+(c[channel]<0?1:0),c[channel],1.2);
 }
 _stimulateTeacher(actions){
  if(!actions)return;
  for(let channel=0;channel<MOTOR_COUNT;channel++){
   const value=Math.max(-1,Math.min(1,Number(actions[channel])||0));if(Math.abs(value)<.025)continue;
   const lane=value<0?1:0,start=OUTPUT_START+(channel*LANES+lane)*OUTPUT_PER_LANE,amplitude=Math.abs(value)*1.2;
   for(let j=0;j<OUTPUT_PER_LANE;j++){const i=start+j,local=i-OUTPUT_START;this._activate(i);this.inputCurrent[i]=amplitude;this.teacherDrive[local]=1}
  }
 }
 _pushEligibility(edge,value,step){
  let slot;
  if(this.eligibilityCount<TRACE_LIMIT){slot=(this.eligibilityHead+this.eligibilityCount)%TRACE_LIMIT;this.eligibilityCount++}
  else{slot=this.eligibilityHead;this.eligibilityHead=(this.eligibilityHead+1)%TRACE_LIMIT}
  this.eligEdgeIdx[slot]=edge;this.eligValue[slot]=value;this.eligStep[slot]=step;
 }
 _applyPlasticity(dopamine,step){
  while(this.eligibilityCount>0){
   const age=step-this.eligStep[this.eligibilityHead];
   if(age<=TRACE_TAU_STEPS)break;
   this.eligibilityHead=(this.eligibilityHead+1)%TRACE_LIMIT;this.eligibilityCount--;
  }
  const signal=Math.max(-1,Math.min(1,Number(dopamine)||0));
  if(!signal||!this.eligibilityCount)return;
  const head=this.eligibilityHead,count=this.eligibilityCount;
  for(let n=0;n<count;n++){
   const slot=(head+n)%TRACE_LIMIT,age=step-this.eligStep[slot];
   const trace=this.eligValue[slot]*Math.exp(-age/TRACE_TAU_STEPS);
   const delta=Math.round(this.learningRate*signal*trace*255);
   if(delta){const edge=this.eligEdgeIdx[slot],previous=this.synapseWeight[edge],next=Math.max(1,Math.min(255,previous+delta));this.synapseWeight[edge]=next;if(next!==previous)this.synapsesModified++}
  }
 }
 step(sensors,dt=1/60,dopamine=0,teacherActions=null){
  if(!Number.isFinite(dt)||dt<=0||dt>.05)throw new RangeError("Passo neuronal deve estar entre 0 e 50 ms.");
  this.stimulate(sensors);
  let teacherSignal=0;
  if(teacherActions){
   let absoluteError=0,signedError=0;
   for(let i=0;i<MOTOR_COUNT;i++){const target=Math.max(-1,Math.min(1,Number(teacherActions[i])||0)),prediction=this.output[i];absoluteError+=Math.abs(target-prediction);signedError+=Math.abs(target)<.05?-Math.abs(prediction):Math.sign(target)*(target-prediction)}
   this.lastTeacherError=absoluteError/MOTOR_COUNT;teacherSignal=Math.max(-1,Math.min(1,signedError*.25));
   this._stimulateTeacher(teacherActions);
  }
  const dtMs=dt*1000,leak=Math.min(1,dtMs/20),step=++this.steps;
  this.spikeCounts.fill(0);this.nextActiveCount=0;let fired=0;
  for(let n=0;n<this.activeCount;n++){
   const i=this.activeList[n];this.activeMask[i]=0;
   if(this.refractory[i]>0){this.refractory[i]=Math.max(0,this.refractory[i]-dtMs);this.membrane[i]=RESTING_MV;this.inputCurrent[i]=0;this.synapticInput[i]=0;if(i>=OUTPUT_START)this.teacherDrive[i-OUTPUT_START]=0;this._queueNext(i);continue}
   const synaptic=this.synapticInput[i];this.synapticInput[i]=0;
   const current=this.inputCurrent[i];this.inputCurrent[i]=0;
   const baseVoltage=this.membrane[i]+(RESTING_MV-this.membrane[i])*leak+synaptic,voltage=baseVoltage+current*dtMs;
   if(voltage>=THRESHOLD_MV){
    this.membrane[i]=SPIKE_MV;this.refractory[i]=REFRACTORY_MS;fired++;
    this._refreshTrace(i,step);this.postTrace[i]=1;this.lastSpikeStep[i]=step;
    if(i>=OUTPUT_START){const local=i-OUTPUT_START,teacherDriven=this.teacherDrive[local]!==0;this.teacherDrive[local]=0;if(!teacherDriven||baseVoltage>=THRESHOLD_MV)this.spikeCounts[Math.floor(local/OUTPUT_PER_LANE)]++}
    const begin=this.rowPtr[i],end=this.rowPtr[i+1],sign=this.neuronSign[i];
    for(let edge=begin;edge<end;edge++){
     const target=this.colIdx[edge],strength=this.synapseWeight[edge];
     this.nextSynapticInput[target]+=sign*strength*(12/255);this._queueNext(target);
     this._refreshTrace(target,step);
     if(target>=OUTPUT_START&&this.postTrace[target]>.02)this._pushEligibility(edge,this.postTrace[target],step);
    }
   }else{
    if(i>=OUTPUT_START)this.teacherDrive[i-OUTPUT_START]=0;
    this.membrane[i]=Math.max(-100,Math.min(20,voltage));
    if(Math.abs(this.membrane[i]-RESTING_MV)>.08||this.nextSynapticInput[i]!==0)this._queueNext(i);
   }
  }
  const old=this.synapticInput;this.synapticInput=this.nextSynapticInput;this.nextSynapticInput=old;
  const oldList=this.activeList;this.activeList=this.nextActiveList;this.nextActiveList=oldList;
  const oldMask=this.activeMask;this.activeMask=this.nextActiveMask;this.nextActiveMask=oldMask;
  this.activeCount=this.nextActiveCount;this.nextActiveCount=0;
  this._applyPlasticity(Math.max(-1,Math.min(1,(Number(dopamine)||0)+teacherSignal)),step);
  const decay=Math.exp(-dt/.12);
  for(let i=0;i<this.motorTrace.length;i++)this.motorTrace[i]=this.motorTrace[i]*decay+this.spikeCounts[i];
  for(let c=0;c<MOTOR_COUNT;c++)this.output[c]=Math.max(-1,Math.min(1,(this.motorTrace[c*LANES]-this.motorTrace[c*LANES+1])/OUTPUT_PER_LANE));
  this.lastSpikes=fired;this.totalSpikes+=fired;this.elapsed+=dt;this.maxFiringRateHz=Math.max(this.maxFiringRateHz,fired/(NEURON_COUNT*dt));
  return this.output;
 }
 mutateSynapses(rate=.015){const probability=Math.max(0,Math.min(.1,Number(rate)||0));let changed=0;for(let edge=0;edge<this.synapseWeight.length;edge++){if(Math.random()<probability){const delta=(Math.random()<.5?-1:1)*(1+Math.floor(Math.random()*12)),previous=this.synapseWeight[edge],next=Math.max(1,Math.min(255,previous+delta));this.synapseWeight[edge]=next;if(next!==previous)changed++}}this.synapsesModified+=changed;return changed}
 mergeSynapses(networks){
  const sources=Array.isArray(networks)?networks.filter(network=>network?.synapseWeight?.length===this.synapseWeight.length&&network.colIdx?.length===this.colIdx.length&&network.colIdx.every((target,index)=>target===this.colIdx[index])):[];
  if(!sources.length)return 0;
  let changed=0;
  for(let edge=0;edge<this.synapseWeight.length;edge++){
   let total=0;for(let i=0;i<sources.length;i++)total+=sources[i].synapseWeight[edge];
   const next=Math.max(1,Math.min(255,Math.round(total/sources.length))),previous=this.synapseWeight[edge];
   if(next!==previous){this.synapseWeight[edge]=next;changed++}
  }
  this.synapsesModified+=changed;return changed;
 }
 punishRecentEligibility(signal=-1){const before=this.synapsesModified;this._applyPlasticity(Math.max(-1,Math.min(1,Number(signal)||0)),this.steps);return this.synapsesModified-before}
 getStats(){return {neurons:NEURON_COUNT,active:this.lastSpikes,lastSpikes:this.lastSpikes,totalSpikes:this.totalSpikes,frequencyHz:this.elapsed>0?this.totalSpikes/(NEURON_COUNT*this.elapsed):0,steps:this.steps,activeNeurons:this.activeCount,synapses:EDGE_COUNT,synapsesModified:this.synapsesModified,eligibilityTraces:this.eligibilityCount,eligibilityCapacity:TRACE_LIMIT,restingMv:RESTING_MV,thresholdMv:THRESHOLD_MV,spikeMv:SPIKE_MV}}
 reset(){
  this.membrane.fill(RESTING_MV);this.refractory.fill(0);this.synapticInput.fill(0);this.nextSynapticInput.fill(0);this.inputCurrent.fill(0);
  this.output.fill(0);this.spikeCounts.fill(0);this.teacherDrive.fill(0);this.motorTrace.fill(0);this.postTrace.fill(0);this.traceStep.fill(0);this.lastSpikeStep.fill(0);
  this.eligibilityHead=0;this.eligibilityCount=0;this.activeMask.fill(0);this.nextActiveMask.fill(0);this.activeCount=0;this.nextActiveCount=0;
  this.totalSpikes=0;this.lastSpikes=0;this.lastTeacherError=0;this.elapsed=0;this.steps=0;this.maxFiringRateHz=0;
 }
}
