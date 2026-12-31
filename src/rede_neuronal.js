export const NEURON_COUNT=150_000;
export const MOTOR_COUNT=10;
export const RESTING_MV=-70;
export const THRESHOLD_MV=-55;
export const SPIKE_MV=30;
export const REFRACTORY_MS=2;
const CHANNELS=10, LANES=2, INPUT_PER_LANE=64, OUTPUT_PER_LANE=64;
const FANOUT=8, EXCITATORY_WEIGHT=16, INHIBITORY_WEIGHT=-16;
const INPUT_SIZE=CHANNELS*LANES*INPUT_PER_LANE;
const OUTPUT_SIZE=CHANNELS*LANES*OUTPUT_PER_LANE;
const HIDDEN_LAYER_SIZE=(NEURON_COUNT-INPUT_SIZE-OUTPUT_SIZE)/4;
const GROUPS=CHANNELS*LANES;
const GROUP_SIZE=HIDDEN_LAYER_SIZE/GROUPS;
if(!Number.isInteger(HIDDEN_LAYER_SIZE)||!Number.isInteger(GROUP_SIZE))throw new Error("Topologia neuronal inválida.");

export class RedeNeuronal {
  constructor({seed=0xD2050, fanout=FANOUT}={}) {
    if(fanout!==FANOUT)throw new RangeError("Esta topologia exige fanout 8.");
    this.count=NEURON_COUNT;
    this.fanout=fanout;
    this.membrane=new Float32Array(NEURON_COUNT);
    this.refractory=new Float32Array(NEURON_COUNT);
    this.inhibitory=new Uint8Array(NEURON_COUNT);
    this.targets=new Int32Array(NEURON_COUNT*FANOUT);
    this.weights=new Int8Array(NEURON_COUNT*FANOUT);
    this.synapticInput=new Float32Array(NEURON_COUNT);
    this.nextSynapticInput=new Float32Array(NEURON_COUNT);
    this.spiked=new Uint8Array(NEURON_COUNT);
    this.inputCurrent=new Float32Array(NEURON_COUNT);
    this.spikeCounts=new Uint32Array(CHANNELS*LANES);
    this.motorTrace=new Float32Array(CHANNELS*LANES);
    this.output=new Float32Array(MOTOR_COUNT);
    this.totalSpikes=0;
    this.lastSpikes=0;
    this.elapsed=0;
    this.simulatedMs=0;
    this.steps=0;
    this.maxFiringRateHz=0;
    this._build(seed>>>0);
    this.membrane.fill(RESTING_MV);
  }

  _build(seed) {
    let state=seed||1;
    const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)/4294967296};
    const inputEnd=INPUT_SIZE;
    const outputStart=NEURON_COUNT-OUTPUT_SIZE;
    const layerStarts=[inputEnd,inputEnd+HIDDEN_LAYER_SIZE,inputEnd+2*HIDDEN_LAYER_SIZE,inputEnd+3*HIDDEN_LAYER_SIZE,outputStart];
    // Input and output populations are paired: positive and negative motor lanes.
    for(let channel=0;channel<CHANNELS;channel++)for(let lane=0;lane<LANES;lane++){
      const group=channel*LANES+lane;
      const start=group*INPUT_PER_LANE;
      for(let j=0;j<INPUT_PER_LANE;j++)this.inhibitory[start+j]=0;
      const out=outputStart+group*OUTPUT_PER_LANE;
      for(let j=0;j<OUTPUT_PER_LANE;j++)this.inhibitory[out+j]=0;
    }
    // Four hidden layers; each motor lane remains topologically separated.
    for(let layer=0;layer<4;layer++){
      const start=layerStarts[layer],end=layerStarts[layer+1];
      for(let channel=0;channel<CHANNELS;channel++)for(let lane=0;lane<LANES;lane++){
        const group=channel*LANES+lane;
        const groupStart=start+group*GROUP_SIZE;
        for(let j=0;j<GROUP_SIZE;j++)this.inhibitory[groupStart+j]=(j%5===0)?1:0;
      }
    }
    for(let source=0;source<NEURON_COUNT;source++){
      const base=source*FANOUT;
      const layer=source<inputEnd?-1:source>=outputStart?4:Math.floor((source-inputEnd)/HIDDEN_LAYER_SIZE);
      if(layer===4)continue;
      let group,local,groupStart,nextStart,nextGroupSize;
      if(layer===-1){
        group=Math.floor(source/INPUT_PER_LANE);
        local=source%INPUT_PER_LANE;
        groupStart=group*INPUT_PER_LANE;
        nextStart=layerStarts[0]+group*GROUP_SIZE;
        nextGroupSize=GROUP_SIZE;
      }else{
        const layerStart=layerStarts[layer];
        const within=source-layerStart;
        group=Math.floor(within/GROUP_SIZE);
        local=within%GROUP_SIZE;
        groupStart=layerStart+group*GROUP_SIZE;
        nextStart=layerStarts[layer+1]+group*(layer===3?OUTPUT_PER_LANE:GROUP_SIZE);
        nextGroupSize=layer===3?OUTPUT_PER_LANE:GROUP_SIZE;
      }
      const sign=this.inhibitory[source]?INHIBITORY_WEIGHT:EXCITATORY_WEIGHT;
      for(let k=0;k<FANOUT;k++){
        const target=k<6
          ? nextStart+Math.floor(random()*nextGroupSize)
          : groupStart+Math.floor(random()*(layer===-1?INPUT_PER_LANE:GROUP_SIZE));
        this.targets[base+k]=target;
        this.weights[base+k]=sign;
      }
    }
  }

  stimulate(commands) {
    if(!commands||commands.length!==MOTOR_COUNT)throw new RangeError("A rede exige exatamente 10 comandos motores.");
    this.inputCurrent.fill(0);
    for(let channel=0;channel<MOTOR_COUNT;channel++){
      const value=Math.max(-1,Math.min(1,Number(commands[channel])||0));
      const lane=value>=0?0:1;
      const start=(channel*LANES+lane)*INPUT_PER_LANE;
      const amplitude=Math.abs(value)*1.2;
      for(let j=0;j<INPUT_PER_LANE;j++)this.inputCurrent[start+j]=amplitude;
    }
  }

  step(commands,dt=1/60) {
    if(!Number.isFinite(dt)||dt<=0||dt>.05)throw new RangeError("Passo neuronal deve estar entre 0 e 50 ms.");
    this.stimulate(commands);
    const dtMs=dt*1000, leak=Math.min(1,dtMs/20);
    this.spiked.fill(0);
    this.spikeCounts.fill(0);
    let fired=0;
    for(let i=0;i<NEURON_COUNT;i++){
      if(this.refractory[i]>0){this.refractory[i]=Math.max(0,this.refractory[i]-dtMs);this.membrane[i]=RESTING_MV;this.synapticInput[i]=0;continue}
      let voltage=this.membrane[i]+(RESTING_MV-this.membrane[i])*leak;
      voltage+=this.synapticInput[i]+this.inputCurrent[i]*dtMs;
      this.synapticInput[i]=0;
      if(voltage>=THRESHOLD_MV){
        this.membrane[i]=SPIKE_MV;
        this.refractory[i]=REFRACTORY_MS;
        this.spiked[i]=1;
        fired++;
        if(i>=NEURON_COUNT-OUTPUT_SIZE){
          const local=i-(NEURON_COUNT-OUTPUT_SIZE);
          this.spikeCounts[Math.floor(local/OUTPUT_PER_LANE)]++;
        }
        const base=i*FANOUT;
        for(let k=0;k<FANOUT;k++)this.nextSynapticInput[this.targets[base+k]]+=this.weights[base+k];
      }else this.membrane[i]=Math.max(-100,Math.min(20,voltage));
    }
    const previous=this.synapticInput;this.synapticInput=this.nextSynapticInput;this.nextSynapticInput=previous;this.nextSynapticInput.fill(0);
    const traceDecay=Math.exp(-dt/.12);
    for(let i=0;i<this.motorTrace.length;i++)this.motorTrace[i]=this.motorTrace[i]*traceDecay+this.spikeCounts[i];
    for(let channel=0;channel<MOTOR_COUNT;channel++){
      const positive=this.motorTrace[channel*LANES];
      const negative=this.motorTrace[channel*LANES+1];
      this.output[channel]=Math.max(-1,Math.min(1,(positive-negative)/OUTPUT_PER_LANE));
    }
    this.lastSpikes=fired;
    this.totalSpikes+=fired;
    this.simulatedMs+=dtMs;
    this.elapsed+=dt;
    this.steps++;
    this.maxFiringRateHz=Math.max(this.maxFiringRateHz,fired/(NEURON_COUNT*dt));
    return this.output;
  }

  getStats(){
    let active=0;
    for(let i=0;i<NEURON_COUNT;i++)if(this.membrane[i]>RESTING_MV+0.1||this.refractory[i]>0)active++;
    return {neurons:NEURON_COUNT,active,lastSpikes:this.lastSpikes,totalSpikes:this.totalSpikes,frequencyHz:this.elapsed>0?this.totalSpikes/(NEURON_COUNT*this.elapsed):0,steps:this.steps,restingMv:RESTING_MV,thresholdMv:THRESHOLD_MV,spikeMv:SPIKE_MV};
  }

  reset(){
    this.membrane.fill(RESTING_MV);this.refractory.fill(0);this.synapticInput.fill(0);this.nextSynapticInput.fill(0);this.inputCurrent.fill(0);this.spiked.fill(0);this.output.fill(0);this.spikeCounts.fill(0);this.motorTrace.fill(0);
    this.totalSpikes=0;this.lastSpikes=0;this.elapsed=0;this.simulatedMs=0;this.steps=0;this.maxFiringRateHz=0;
  }
}
