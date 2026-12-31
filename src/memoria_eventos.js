export class MemoriaEventos {
 constructor({capacity=512,horizon=8,decay=.72,creditScale=.35}={}){
  this.capacity=capacity;this.horizon=horizon;this.decay=decay;this.creditScale=creditScale;
  this.records=[];this.counts=Object.create(null);this.lastEvent=null;
 }
 record(type,{state=[],action=[],outcome=0,severity=1,step=0,details=null,trajectoryId=null}={}){
  if(typeof type!=="string"||!type.trim())throw new TypeError("Evento precisa ter um tipo identificado.");
  if(!Array.isArray(state)||!Array.isArray(action))throw new TypeError("Contexto do evento inválido.");
  const event={type,state:state.map(Number),action:action.map(Number),outcome:Math.max(-1,Math.min(1,(Number(outcome)||0)*Math.max(0,Math.min(1,Number(severity)||0)))),severity:Math.max(0,Math.min(1,Number(severity)||0)),step:Number(step)||0,trajectoryId,details:details&&typeof details==="object"?{...details}:null};
  this.records.push(event);if(this.records.length>this.capacity)this.records.shift();
  this.counts[type]=(this.counts[type]||0)+1;this.lastEvent=event;return event;
 }
 assignCredit(transitions,event){
  if(!Array.isArray(transitions)||!event||!event.outcome)return 0;
  let updated=0,age=0;
  for(let i=transitions.length-2;i>=0&&age<this.horizon;i--){
   const transition=transitions[i];if(!transition||(event.trajectoryId==null?transition.trajectoryId!=null:transition.trajectoryId!==event.trajectoryId))continue;
   age++;
   const credit=event.outcome*this.creditScale*Math.pow(this.decay,age-1);
   transition.reward=Math.max(-3,Math.min(3,transition.reward+credit));
   transition.events??=[];transition.events.push({type:event.type,age,outcome:event.outcome});
   updated++;
  }
  return updated;
 }
 getStats(){
  return {total:Object.values(this.counts).reduce((sum,count)=>sum+count,0),stored:this.records.length,counts:{...this.counts},lastEvent:this.lastEvent?.type||"—",lastOutcome:this.lastEvent?.outcome??0};
 }
 exportState(){return {format:"drosophila-event-memory-v1",records:this.records,counts:{...this.counts}}}
 importState(data){
  if(!data||data.format!=="drosophila-event-memory-v1"||!Array.isArray(data.records))throw new Error("Memória de eventos incompatível.");
  this.records=data.records.slice(-this.capacity).filter(e=>typeof e.type==="string"&&Array.isArray(e.state)&&Array.isArray(e.action));
  this.counts=Object.assign(Object.create(null),data.counts||{});
  this.lastEvent=this.records.at(-1)||null;
 }
}
