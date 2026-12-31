const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,v));
const randomFactory=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
const GENE_NAMES=["wingPower","wingBalance","wingFrequency","pitchStability","rollStability","yawControl","forwardThrust","fatigueResistance","energyEfficiency","landingControl","foodSensitivity","waterSensitivity","feedingDrive","drinkingDrive","restThreshold","exploration","obstacleAvoidance","navigation"];
const DEFAULT_GENOME=Object.freeze([.82,.5,.72,.78,.76,.55,.62,.68,.72,.7,.7,.7,.72,.72,.62,.55,.7,.65]);
export class EvolucaoDrosophila{
 constructor({populationSize=24,seed=0xD2050,mutationRate=.12,eliteRate=.125}={}){
  this.populationSize=Math.max(8,Math.min(128,Math.floor(populationSize)));
  this.mutationRate=clamp(mutationRate,.01,.8);this.eliteCount=Math.max(2,Math.floor(this.populationSize*eliteRate));
  this.random=randomFactory(seed>>>0);this.generation=0;this.bestFitness=-Infinity;this.bestGenome=null;this.bestMetrics=null;
  this.population=Array.from({length:this.populationSize},(_,i)=>i===0?Float32Array.from(DEFAULT_GENOME):this.randomGenome());
  this.fitness=new Float64Array(this.populationSize);this.metrics=new Array(this.populationSize);
 }
 randomGenome(){return Float32Array.from({length:GENE_NAMES.length},()=>.15+this.random()*.7)}
 evaluate(genome){
  const [wing,balance,frequency,pitch,roll,yaw,thrust,endurance,efficiency,landing,foodSense,waterSense,feeding,drinking,rest,exploration,avoidance,navigation]=genome;
  const lift=wing*(.72+.28*frequency)*(1-.22*(1-balance)),takeoff=clamp((lift-.34)/.48);
  const stability=clamp(.48*pitch+.34*roll+.18*balance),directional=clamp(.4*yaw+.35*thrust+.25*navigation);
  const energyCost=wing*(.55+.45*frequency)*(1-.35*efficiency),fatigueCost=wing*(.5+.5*frequency)*(1-.7*endurance);
  const sustainable=clamp(1-energyCost*.58-fatigueCost*.48);
  const flightSeconds=120*takeoff*clamp((lift-.15)/.7)*stability*sustainable;
  const flightControl=clamp(.35*landing+.25*pitch+.2*roll+.2*avoidance);
  const foodAccess=clamp(.28*foodSense+.27*feeding+.2*exploration+.15*navigation+.1*avoidance);
  const waterAccess=clamp(.3*waterSense+.3*drinking+.2*exploration+.2*navigation);
  const restQuality=clamp(.45*rest+.3*endurance+.15*efficiency+.1*avoidance);
  const resourceBalance=clamp(.5*foodAccess+.5*waterAccess);
  const survival=clamp(.12+.32*resourceBalance+.25*restQuality+.18*sustainable+.13*flightControl);
  const estimatedFood=120*foodAccess*.55,estimatedWater=120*waterAccess*.55;
  const distance=flightSeconds*directional*(.35+.65*thrust);
  const score=survival*100+Math.min(120,flightSeconds)*.22+flightControl*12+resourceBalance*24+restQuality*18+stability*8+exploration*4;
  return {score,survival,flightSeconds,distance,stability,sustainable,flightControl,foodAccess,waterAccess,restQuality,estimatedFood,estimatedWater,takeoff:takeoff>.7};
 }
 rank(){
  let best=-Infinity,bestIndex=0;
  for(let i=0;i<this.populationSize;i++){const m=this.evaluate(this.population[i]);this.fitness[i]=m.score;this.metrics[i]=m;if(m.score>best){best=m.score;bestIndex=i}}
  if(best>this.bestFitness){this.bestFitness=best;this.bestGenome=Float32Array.from(this.population[bestIndex]);this.bestMetrics={...this.metrics[bestIndex]}}
  return Array.from({length:this.populationSize},(_,i)=>i).sort((a,b)=>this.fitness[b]-this.fitness[a]);
 }
 nextGeneration(){
  const order=this.rank(),next=new Array(this.populationSize);
  for(let i=0;i<this.eliteCount;i++)next[i]=Float32Array.from(this.population[order[i]]);
  const parentPool=Math.max(this.eliteCount,Math.floor(this.populationSize*.55));
  for(let i=this.eliteCount;i<this.populationSize;i++){
   const a=this.population[order[Math.floor(this.random()*parentPool)]],b=this.population[order[Math.floor(this.random()*parentPool)]],child=new Float32Array(GENE_NAMES.length);
   for(let g=0;g<GENE_NAMES.length;g++){let value=this.random()<.5?a[g]:b[g];if(this.random()<this.mutationRate)value+=(this.random()*2-1)*(.08+this.mutationRate*.22);child[g]=clamp(value)}
   next[i]=child;
  }
  this.population=next;this.generation++;return this.generation;
 }
 run(generations=1){const count=Math.max(0,Math.floor(generations));for(let i=0;i<count;i++)this.nextGeneration();this.rank();return this.getProgress()}
 getProgress(){return {generation:this.generation,population:this.populationSize,bestFitness:this.bestFitness,bestMetrics:this.bestMetrics?{...this.bestMetrics}:null,bestGenome:this.bestGenome?Array.from(this.bestGenome):null}}
 exportBest(){if(!this.bestGenome)this.rank();const genes=Object.fromEntries(GENE_NAMES.map((name,i)=>[name,this.bestGenome[i]]));return {format:"drosophila-survival-genome-v2",evaluation:"heuristic-estimate-not-physics",generation:this.generation,fitness:this.bestFitness,metrics:this.bestMetrics,genes}}
}
