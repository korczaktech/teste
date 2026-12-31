export const NEURON_COUNT=150_000;
export const MOTOR_COUNT=10;
export const RESTING_MV=-70;
export const THRESHOLD_MV=-55;
export const SPIKE_MV=30;
export const REFRACTORY_MS=2;
const CHANNELS=10, LANES=2, INPUT_PER_LANE=64, OUTPUT_PER_LANE=64;
const FANOUT=8, INPUT_SIZE=CHANNELS*LANES*INPUT_PER_LANE;
const OUTPUT_SIZE=CHANNELS*LANES*OUTPUT_PER_LANE;
const HIDDEN_LAYER_SIZE=(NEURON_COUNT-INPUT_SIZE-OUTPUT_SIZE)/4;
const GROUPS=CHANNELS*LANES, GROUP_SIZE=HIDDEN_LAYER_SIZE/GROUPS;
const TRACE_TAU_STEPS=6, TRACE_LIMIT=100_000;
if(!Number.isInteger(HIDDEN_LAYER_SIZE)||!Number.isInteger(GROUP_SIZE))throw new Error("Topologia neuronal inválida.");

export class RedeNeuronal {
  constructor({seed=0xD2050,fanout=FANOUT,learningRate=.025}={}) {
    if(fanout!==FANOUT)throw new RangeError("Esta topologia exige fanout 8.");
    this.count=NEURON_COUNT;this.fanout=fanout;this.learningRate=learningRate;
    this.membrane=new Float32Array(NEURON_COUNT);this.refractory=new Float32Array(NEURON_COUNT);
    this.inhibitory=new Uint8Array(NEURON_COUNT);this.neuronSign=new Int8Array(NEURON_COUNT);
    // CSR: rowPtr[source..source+1] delimita as sinapses de cada neurônio.
    this.rowPtr=new Uint32Array(NEURON_COUNT+1);this.colIdx=new Uint32Array(NEURON_COUNT*FANOUT);
    this.synapseWeight=new Uint8Array(NEURON_COUNT*FANOUT);
    this.inputCurrent=new Float32Array(NEURON_COUNT);this.synapticInput=new Float32Array(NEURON_COUNT);this.nextSynapticInput=new Float32Array(NEURON_COUNT);
    this.spikeCounts=new Uint32Array(CHANNELS*LANES);
    this.motorTrace=new Float32Array(CHANNELS*LANES);this.output=new Float32Array(MOTOR_COUNT);
    this.preTrace=new Float32Array(NEURON_COUNT);this.postTrace=new Float32Array(NEURON_COUNT);
    this.traceStep=new Uint32Array(NEURON_COUNT);this.lastSpikeStep=new Uint32Array(NEURON_COUNT);this.eligibility=new Map();
    this.activeList=new Int32Array(NEURON_COUNT);this.nextActiveList=new Int32Array(NEURON_COUNT);
    this.activeMask=new Uint8Array(NEURON_COUNT);this.nextActiveMask=new Uint8Array(NEURON_COUNT);
    this.activeCount=0;this.nextActiveCount=0;this.totalSpikes=0;this.lastSpikes=0;
    this.elapsed=0;this.simulatedMs=0;this.steps=0;this.maxFiringRateHz=0;this._build(seed>>>0);
    this.membrane.fill(RESTING_MV);
  }

  _build(seed) {
    let state=seed||1;const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296};
    const outputStart=NEURON_COUNT-OUTPUT_SIZE;
    const layerStarts=[INPUT_SIZE,INPUT_SIZE+HIDDEN_LAYER_SIZE,INPUT_SIZE+2*HIDDEN_LAYER_SIZE,INPUT_SIZE+3*HIDDEN_LAYER_SIZE,outputStart];
    for(let layer=0;layer<4;layer++){const start=layerStarts[layer],end=layerStarts[layer+1];for(let channel=0;channel<CHANNELS;channel++)for(let lane=0;lane<LANES;lane++){const group=channel*LANES+lane,base=start+group*GROUP_SIZE;for(let j=0;j<GROUP_SIZE;j++)this.inhibitory[base+j]=(j%5===0)?1:0}}
    for(let i=0;i<NEURON_COUNT;i++)this.neuronSign[i]=i>=outputStart?1:(this.inhibitory[i]?-1:1);
    for(let source=0;source<NEURON_COUNT;source++){
      this.rowPtr[source]=source*FANOUT;
      const layer=source<INPUT_SIZE?-1:source>=outputStart?4:Math.floor((source-INPUT_SIZE)/HIDDEN_LAYER_SIZE);
      if(layer===4)continue;
      let group,groupStart,nextStart,nextSize;
      if(layer===-1){group=Math.floor(source/INPUT_PER_LANE);groupStart=group*INPUT_PER_LANE;nextStart=layerStarts[0]+group*GROUP_SIZE;nextSize=GROUP_SIZE}
      else{const start=layerStarts[layer],within=source-start;group=Math.floor(within/GROUP_SIZE);groupStart=start+group*GROUP_SIZE;nextStart=layerStarts[layer+1]+group*(layer===3?OUTPUT_PER_LANE:GROUP_SIZE);nextSize=layer===3?OUTPUT_PER_LANE:GROUP_SIZE}
      for(let k=0;k<FANOUT;k++){
        const edge=source*FANOUT+k,target=k<6?nextStart+Math.floor(random()*nextSize):groupStart+Math.floor(random()*(layer===-1?INPUT_PER_LANE:GROUP_SIZE));
        this.colIdx[edge]=target;this.synapseWeight[edge]=180;
      }
    }
    this.rowPtr[NEURON_COUNT]=this.colIdx.length;
  }

  _activate(index){if(index<0||index>=NEURON_COUNT||this.activeMask[index])return;this.activeMask[index]=1;this.activeList[this.activeCount++]=index}
  _refreshTrace(index,step){const elapsed=step-this.traceStep[index];if(elapsed>0){const decay=Math.exp(-elapsed/TRACE_TAU_STEPS);this.preTrace[index]*=decay;this.postTrace[index]*=decay;this.traceStep[index]=step}}
  _encodeSensors(sensors){
    if(!sensors||sensors.length!==21)throw new RangeError("A rede LIF exige exatamente 21 sensores.");
    const s=sensors,clamp=v=>Math.max(-1,Math.min(1,Number(v)||0));
    return [clamp(s[1]-s[0]),clamp(s[3]-s[2]),clamp((s[4]-.5)*2),clamp(s[10]),clamp(s[11]),clamp(s[12]),clamp(s[13]),clamp(s[18]),clamp(s[20]),clamp((s[15]+s[16]-1))];
  }
  stimulate(sensors){const commands=this._encodeSensors(sensors);for(let channel=0;channel<CHANNELS;channel++){const value=commands[channel],lane=value>=0?0:1,start=(channel*LANES+lane)*INPUT_PER_LANE,amplitude=Math.abs(value)*1.2;for(let j=0;j<INPUT_PER_LANE;j++){const i=start+j;this._activate(i);this.inputCurrent[i]=amplitude}}}
  _applyPlasticity(dopamine,step){
    if(!this.eligibility.size)return;
    const signal=Math.max(-1,Math.min(1,Number(dopamine)||0));
    for(const [edge,trace] of this.eligibility){
      const target=this.colIdx[edge];
      const timed=trace>0&&this.lastSpikeStep[target]===step?Math.min(1,trace+.25):trace;
      const next=timed*Math.exp(-1/TRACE_TAU_STEPS);
      if(Math.abs(next)<.015){this.eligibility.delete(edge);continue}
      this.eligibility.set(edge,next);
      if(signal){const delta=Math.round(this.learningRate*signal*next*255);if(delta)this.synapseWeight[edge]=Math.max(1,Math.min(255,this.synapseWeight[edge]+delta))}
    }
  }
  step(sensors,dt=1/60,dopamine=0){
    if(!Number.isFinite(dt)||dt<=0||dt>.05)throw new RangeError("Passo neuronal deve estar entre 0 e 50 ms.");
    this.stimulate(sensors);const dtMs=dt*1000,leak=Math.min(1,dtMs/20),step=++this.steps;
    this.spikeCounts.fill(0);this.nextActiveCount=0;let fired=0;
    for(let n=0;n<this.activeCount;n++){
      const i=this.activeList[n];this.activeMask[i]=0;
      if(this.refractory[i]>0){this.refractory[i]=Math.max(0,this.refractory[i]-dtMs);this.membrane[i]=RESTING_MV;if(this.refractory[i]>0)this._queueNext(i);continue}
      let voltage=this.membrane[i]+(RESTING_MV-this.membrane[i])*leak+this.synapticInput[i]+this.inputCurrent[i]*dtMs;
      this.synapticInput[i]=0;this.inputCurrent[i]=0;
      if(voltage>=THRESHOLD_MV){
        this.membrane[i]=SPIKE_MV;this.refractory[i]=REFRACTORY_MS;fired++;
        this._refreshTrace(i,step);this.preTrace[i]=1;this.postTrace[i]=1;this.lastSpikeStep[i]=step;
        if(i>=NEURON_COUNT-OUTPUT_SIZE){const local=i-(NEURON_COUNT-OUTPUT_SIZE);this.spikeCounts[Math.floor(local/OUTPUT_PER_LANE)]++}
        const begin=this.rowPtr[i],end=this.rowPtr[i+1],sign=this.neuronSign[i];
        for(let edge=begin;edge<end;edge++){
          const target=this.colIdx[edge],strength=this.synapseWeight[edge];
          this.nextSynapticInput[target]+=sign*strength*(24/255);this._queueNext(target);
          this._refreshTrace(target,step);
          if(this.eligibility.size<TRACE_LIMIT){const timing=this.postTrace[target]>.02?-this.postTrace[target]:1;this.eligibility.set(edge,timing)}
        }
      }else{
        this.membrane[i]=Math.max(-100,Math.min(20,voltage));
        if(Math.abs(this.membrane[i]-RESTING_MV)>.08||this.nextSynapticInput[i]!==0)this._queueNext(i);
      }
    }
    const old=this.synapticInput;this.synapticInput=this.nextSynapticInput;this.nextSynapticInput=old;
    const oldList=this.activeList;this.activeList=this.nextActiveList;this.nextActiveList=oldList;
    const oldMask=this.activeMask;this.activeMask=this.nextActiveMask;this.nextActiveMask=oldMask;this.activeCount=this.nextActiveCount;this.nextActiveCount=0;
    this._applyPlasticity(dopamine,step);
    const decay=Math.exp(-dt/.12);for(let i=0;i<this.motorTrace.length;i++)this.motorTrace[i]=this.motorTrace[i]*decay+this.spikeCounts[i];
    for(let c=0;c<MOTOR_COUNT;c++)this.output[c]=Math.max(-1,Math.min(1,(this.motorTrace[c*LANES]-this.motorTrace[c*LANES+1])/OUTPUT_PER_LANE));
    this.lastSpikes=fired;this.totalSpikes+=fired;this.simulatedMs+=dtMs;this.elapsed+=dt;
    this.maxFiringRateHz=Math.max(this.maxFiringRateHz,fired/(NEURON_COUNT*dt));return this.output;
  }
  _queueNext(index){if(index<0||index>=NEURON_COUNT||this.nextActiveMask[index])return;this.nextActiveMask[index]=1;this.nextActiveList[this.nextActiveCount++]=index}
  getStats(){return {neurons:NEURON_COUNT,active:this.lastSpikes,lastSpikes:this.lastSpikes,totalSpikes:this.totalSpikes,frequencyHz:this.elapsed>0?this.totalSpikes/(NEURON_COUNT*this.elapsed):0,steps:this.steps,activeNeurons:this.activeCount,synapses:this.colIdx.length,eligibilityTraces:this.eligibility.size,restingMv:RESTING_MV,thresholdMv:THRESHOLD_MV,spikeMv:SPIKE_MV}}
  reset(){this.membrane.fill(RESTING_MV);this.refractory.fill(0);this.synapticInput.fill(0);this.nextSynapticInput.fill(0);this.inputCurrent.fill(0);this.output.fill(0);this.spikeCounts.fill(0);this.motorTrace.fill(0);this.preTrace.fill(0);this.postTrace.fill(0);this.traceStep.fill(0);this.lastSpikeStep.fill(0);this.eligibility.clear();this.activeMask.fill(0);this.nextActiveMask.fill(0);this.activeCount=0;this.nextActiveCount=0;this.totalSpikes=0;this.lastSpikes=0;this.elapsed=0;this.simulatedMs=0;this.steps=0;this.maxFiringRateHz=0}
}
