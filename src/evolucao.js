const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,v));
const randomFactory=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
const GENE_COUNT=10;
const DEFAULT_GENOME=Object.freeze([.82,.5,.72,.78,.76,.55,.62,.68,.72,.7]);

export class EvolucaoDrosophila{
 constructor({populationSize=24,seed=0xD2050,mutationRate=.12,eliteRate=.125}={}){
  this.populationSize=Math.max(8,Math.min(128,Math.floor(populationSize)));
  this.mutationRate=clamp(mutationRate,.01,.8);this.eliteCount=Math.max(2,Math.floor(this.populationSize*eliteRate));
  this.random=randomFactory(seed>>>0);this.generation=0;this.bestFitness=-Infinity;this.bestGenome=null;this.bestMetrics=null;
  this.population=Array.from({length:this.populationSize},(_,i)=>i===0?Float32Array.from(DEFAULT_GENOME):this.randomGenome());
  this.fitness=new Float64Array(this.populationSize);this.metrics=new Array(this.populationSize);
 }
 randomGenome(){return Float32Array.from({length:GENE_COUNT},()=>.15+this.random()*.7)}
 evaluate(genome){
  const [wing,balance,frequency,pitch,roll,yaw,thrust,endurance,efficiency,landing]=genome;
  const lift=wing*(.72+.28*frequency)*(1-.22*(1-balance));
  const takeoff=clamp((lift-.34)/.48);
  const verticalMargin=lift-.5;
  const stability=clamp(.48*pitch+.34*roll+.18*balance);
  const directional=clamp(.55*yaw+.45*thrust);
  const cruise=clamp((verticalMargin+.35)/.75)*stability;
  const energyCost=wing*(.55+.45*frequency)*(1-.35*efficiency);
  const fatigueCost=wing*(.5+.5*frequency)*(1-.7*endurance);
  const sustainable=clamp(1-energyCost*.58-fatigueCost*.48);
  const landingControl=clamp(.45*landing+.3*pitch+.25*roll);
  const flightSeconds=120*takeoff*cruise*sustainable;
  const distance=flightSeconds*directional*(.35+.65*thrust);
  const survival=clamp(.35+.65*stability-.2*(1-balance));
  const score=flightSeconds*2.4+distance*.35+stability*18+sustainable*24+landingControl*16+survival*12;
  return {score,flightSeconds,distance,stability,sustainable,landingControl,takeoff:takeoff>.7};
 }
 rank(){
  let best=-Infinity,bestIndex=0;
  for(let i=0;i<this.populationSize;i++){const m=this.evaluate(this.population[i]);this.fitness[i]=m.score;this.metrics[i]=m;if(m.score>best){best=m.score;bestIndex=i}}
  if(best>this.bestFitness){this.bestFitness=best;this.bestGenome=Float32Array.from(this.population[bestIndex]);this.bestMetrics={...this.metrics[bestIndex]}}
  const order=Array.from({length:this.populationSize},(_,i)=>i).sort((a,b)=>this.fitness[b]-this.fitness[a]);
  return order;
 }
 nextGeneration(){
  const order=this.rank(),next=new Array(this.populationSize);
  for(let i=0;i<this.eliteCount;i++)next[i]=Float32Array.from(this.population[order[i]]);
  const parentPool=Math.max(this.eliteCount,Math.floor(this.populationSize*.55));
  for(let i=this.eliteCount;i<this.populationSize;i++){
   const a=this.population[order[Math.floor(this.random()*parentPool)]],b=this.population[order[Math.floor(this.random()*parentPool)]],child=new Float32Array(GENE_COUNT);
   for(let g=0;g<GENE_COUNT;g++){
    let value=this.random()<.5?a[g]:b[g];
    if(this.random()<this.mutationRate)value+=(this.random()*2-1)*(.08+this.mutationRate*.22);
    child[g]=clamp(value);
   }
   next[i]=child;
  }
  this.population=next;this.generation++;
  return this.generation;
 }
 run(generations=1){const count=Math.max(0,Math.floor(generations));for(let i=0;i<count;i++)this.nextGeneration();this.rank();return this.getProgress()}
 getProgress(){return {generation:this.generation,population:this.populationSize,bestFitness:this.bestFitness,bestMetrics:this.bestMetrics?{...this.bestMetrics}:null,bestGenome:this.bestGenome?Array.from(this.bestGenome):null}}
 exportBest(){if(!this.bestGenome)this.rank();return {format:"drosophila-evolved-genome-v1",generation:this.generation,fitness:this.bestFitness,metrics:this.bestMetrics,genes:{wingPower:this.bestGenome[0],wingBalance:this.bestGenome[1],wingFrequency:this.bestGenome[2],pitchStability:this.bestGenome[3],rollStability:this.bestGenome[4],yawControl:this.bestGenome[5],forwardThrust:this.bestGenome[6],fatigueResistance:this.bestGenome[7],energyEfficiency:this.bestGenome[8],landingControl:this.bestGenome[9]}}}
}
