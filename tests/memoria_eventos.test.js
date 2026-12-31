import test from "node:test";
import assert from "node:assert/strict";
import {MemoriaEventos} from "../src/memoria_eventos.js";

test("identifica e contabiliza eventos diferentes sem confundi-los",()=>{
 const memory=new MemoriaEventos();
 memory.record("colisao_parede",{state:[.8,0],action:[1,0],outcome:-1});
 memory.record("alimentacao",{state:[.1,.9],action:[0,1],outcome:1});
 const stats=memory.getStats();
 assert.equal(stats.total,2);
 assert.equal(stats.counts.colisao_parede,1);
 assert.equal(stats.counts.alimentacao,1);
 assert.equal(stats.lastEvent,"alimentacao");
});

test("associa consequência negativa às ações anteriores com decaimento temporal",()=>{
 const memory=new MemoriaEventos({horizon:3,decay:.5,creditScale:.4});
 const transitions=Array.from({length:4},(_,i)=>({reward:0,events:[],action:[i]}));
 const event=memory.record("colisao_parede",{state:[1,0],action:[1,0],outcome:-1});
 const updated=memory.assignCredit(transitions,event);
 assert.equal(updated,3);
 assert.ok(transitions[3].reward<0,"a ação que causou o evento recebe crédito");
 assert.ok(transitions[2].reward<0);
 assert.ok(transitions[1].reward<0);
 assert.ok(transitions[3].reward<transitions[2].reward);
 assert.ok(transitions[2].reward<transitions[1].reward);
 assert.equal(transitions[0].reward,0);
 assert.equal(transitions[3].events[0].type,"colisao_parede");
});

test("consequências positivas reforçam experiências anteriores sem regra motora fixa",()=>{
 const memory=new MemoriaEventos({horizon:2,creditScale:.5});
 const transitions=[{reward:0,events:[]},{reward:0,events:[]}];
 const event=memory.record("alimentacao",{state:[.2],action:[-.3,.7],outcome:1});
 memory.assignCredit(transitions,event);
 assert.ok(transitions[1].reward>transitions[0].reward,"a ação que causou o evento recebe o maior reforço");
 assert.deepEqual(event.action,[-.3,.7]);
 assert.deepEqual(event.state,[.2]);
});

test("memória limita histórico e preserva contadores",()=>{
 const memory=new MemoriaEventos({capacity:2});
 for(let i=0;i<4;i++)memory.record("queda",{state:[i],action:[0],outcome:-.5});
 assert.equal(memory.records.length,2);
 assert.equal(memory.getStats().counts.queda,4);
});

test("exportação e importação preservam a memória de eventos",()=>{
 const source=new MemoriaEventos();
 source.record("colisao_objeto",{state:[.4],action:[.2],outcome:-.8,step:12});
 const target=new MemoriaEventos();target.importState(source.exportState());
 assert.deepEqual(target.getStats(),source.getStats());
 assert.deepEqual(target.records,source.records);
});

test("rejeita eventos sem identificação",()=>{
 const memory=new MemoriaEventos();
 assert.throws(()=>memory.record("",{}),/tipo identificado/);
});

test("crédito de evento não atravessa trajetórias paralelas",()=>{
 const memory=new MemoriaEventos({horizon:4,creditScale:.5});
 const transitions=[
  {reward:0,events:[],trajectoryId:"arena-1"},
  {reward:0,events:[],trajectoryId:"arena-2"},
  {reward:0,events:[],trajectoryId:"arena-2"},
  {reward:0,events:[],trajectoryId:"arena-1"}
 ];
 const event=memory.record("colisao_parede",{state:[1],action:[1],outcome:-1,trajectoryId:"arena-1"});
 assert.equal(memory.assignCredit(transitions,event),2);
 assert.ok(transitions[0].reward<0);
 assert.ok(transitions[3].reward<0);
 assert.equal(transitions[1].reward,0);
 assert.equal(transitions[2].reward,0);
});

test("a ação atual recebe crédito mesmo sem transições anteriores",()=>{const memory=new MemoriaEventos({creditScale:.4});const transitions=[{reward:0,events:[],trajectoryId:"life-1"}];const event=memory.record("colisao_parede",{state:[1],action:[.8],outcome:-1,trajectoryId:"life-1"});assert.equal(memory.assignCredit(transitions,event),1);assert.ok(transitions[0].reward<0);assert.equal(transitions[0].events[0].age,0)});
