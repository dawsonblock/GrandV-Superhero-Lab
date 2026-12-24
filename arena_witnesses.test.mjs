import test from 'node:test';
import assert from 'node:assert/strict';
import {createArenaWitnesses} from './arena_witnesses.mjs';

function fixture(routines,squad){
  const events=[], actions=[], locked=new Set(), dead=new Set();
  const positions=[[0,0,0],[0,8,0],[0,90,0]];
  const role=['Civilian','Officer','Civilian'];
  const ops={routines,squad,now:()=>1000, eye:id=>positions[id],forward:()=>[0,1,0],visible:(_,__,id)=>id===0,
    living:w=>!dead.has(w.id),ready:id=>!locked.has(id),act:(w,choice)=>{actions.push([w.id,choice]);return true;},resume(){}};
  const ai=createArenaWitnesses(ops,e=>events.push(e));
  positions.forEach((_,id)=>ai.add({id},role[id],'Witness '+id));
  const event=t=>events.filter(e=>e.type===t).at(-1);
  return {ai,actions,locked,dead,event};
}
test('one confirmed collision gives each witness a different account at event time',()=>{
  const {ai,event}=fixture();
  ai.observe('impact',[0,12,0],[5,7]);ai.tick(1000,true);
  const people=event('npc_roster').people;
  assert.deepEqual(people.map(w=>w.facts.map(f=>f.sense)),[['saw'],['heard'],[]]);
  assert.equal(people[1].facts[0].kind,'noise');
  assert.doesNotMatch(people[1].facts[0].text,/officer/i);
});
test('a release is never remembered as a confirmed hit and participants do not witness their own throw',()=>{
  const {ai,event}=fixture();
  ai.observe('release',[0,12,0],[1]);ai.tick(1000,true);
  const people=event('npc_roster').people;
  assert.deepEqual(people.map(w=>w.facts.map(f=>f.kind)),[['release'],[],[]]);
});
test('a valid model choice becomes an action and a warning is attributed as hearsay',()=>{
  const {ai,event,actions}=fixture();
  ai.observe('impact',[0,12,0]);ai.tick(1000,true);
  const choice=event('npc_choice');
  ai.tick(1250,true,{ticket:choice.ticket,index:choice.options.indexOf('warn')});
  assert.deepEqual(actions,[[0,'warn']]);assert.equal(event('npc_reaction').source,'model');
  assert.equal(event('npc_roster').people[1].facts.at(-1).sense,'told');
});
test('a held, dead, or post-round witness never applies a delayed choice',()=>{
  for(const reason of ['held','dead','aftermath']){
    const {ai,event,actions,locked,dead}=fixture();ai.observe('impact',[0,12,0]);ai.tick(1000,true);
    if(reason==='held')locked.add(0);
    if(reason==='dead')dead.add(0);
    ai.tick(1300,reason!=='aftermath',{ticket:event('npc_choice').ticket,index:0});
    assert.deepEqual(actions,[]);
  }
});
test('a stale ticket is ignored and timeout uses a local reflex',()=>{
  const {ai,event,actions}=fixture();ai.observe('impact',[0,12,0]);ai.tick(1000,true);
  ai.tick(1250,true,{ticket:999,index:1});assert.deepEqual(actions,[]);
  ai.tick(5900,true);assert.deepEqual(actions,[[0,'flee']]);assert.equal(event('npc_reaction').source,'reflex');
});
test('an incident takes priority over a pending errand even if its model reply arrives on the same tick',()=>{
  let accepted=false;
  const offer={options:['shop','meet'],finished:'work',hour:12,accept:()=>{accepted=true;}};
  const {ai,event,actions}=fixture({tick(){},suspend(){},nextChoice:()=>offer});
  ai.tick(1000,true);
  const errand=event('npc_choice');
  assert.equal(errand.mode,'routine');
  ai.observe('impact',[0,12,0]);
  ai.tick(1400,true,{ticket:errand.ticket,index:1});
  const reaction=event('npc_choice');
  assert.notEqual(reaction.ticket,errand.ticket);
  ai.tick(1600,true,{ticket:reaction.ticket,index:reaction.options.indexOf('flee')});
  assert.equal(accepted,false);
  assert.deepEqual(actions,[[0,'flee']]);
});
test('nearby gunfire interrupts a civilian immediately and repeated noise does not restart their flight',()=>{
  const {ai,actions,event}=fixture();
  ai.observe('gunfire',[0,5,0]);ai.tick(1000,true);
  assert.deepEqual(actions,[[0,'flee']]);
  assert.equal(event('npc_reaction').source,'reflex');
  ai.observe('blast',[0,4,0]);ai.tick(1400,true);
  assert.deepEqual(actions,[[0,'flee']]);
  assert.deepEqual(event('npc_roster').people[2].facts,[]);
});

test('heard-only witnesses inside wall range skip the sightline raycast',()=>{
  const events=[],casts=[];
  const positions=[[0,0,0],[0,30,0]];
  const ops={now:()=>1000,eye:id=>positions[id],forward:()=>[0,1,0],
    visible:(a,b,id)=>{casts.push(id);return true;},
    living:()=>true,ready:()=>true,act:()=>true,resume(){}};
  const ai=createArenaWitnesses(ops,e=>events.push(e));
  positions.forEach((_,id)=>ai.add({id},'Civilian','W'+id));
  ai.observe('blast',[0,10,0]);ai.tick(1000,true);
  assert.deepEqual(casts,[0]);
  const people=events.filter(e=>e.type==='npc_roster').at(-1).people;
  assert.equal(people[0].facts[0].sense,'saw');
  assert.equal(people[1].facts[0].sense,'heard');
  assert.equal(people[1].facts[0].kind,'noise');
});

test('a sight-only kind never asks for heading or liveness past its range',()=>{
  const calls={living:[],forward:[],visible:[]};
  const positions=[[0,0,0],[0,50,0]];
  const ops={now:()=>1000,eye:id=>positions[id],
    forward:id=>{calls.forward.push(id);return [0,1,0];},
    visible:(a,b,id)=>{calls.visible.push(id);return true;},
    living:w=>{calls.living.push(w.id);return true;},
    ready:()=>true,act:()=>true,resume(){}};
  const ai=createArenaWitnesses(ops,e=>e);
  positions.forEach((_,id)=>ai.add({id},'Civilian','W'+id));
  ai.observe('release',[0,10,0]);
  assert.deepEqual(calls.living,[0]);
  assert.deepEqual(calls.forward,[0]);
  assert.deepEqual(calls.visible,[0]);
});

test('officers can name a new caller immediately and after a full buffer of later sounds',()=>{
  let send=true;
  const squad={tick(people,now,fight,receive){
    if(send && now===1100){
      receive(people[1],people[0],{id:1,point:[0,8,0]});
      send=false;
    }
  }};
  const {ai,event}=fixture(null,squad);
  ai.tick(1000,true);
  ai.tick(1100,true);
  const radioFacts=()=>event('npc_roster').people[1].facts.filter(f=>f.kind==='radio');
  assert.equal(radioFacts()[0].text,'Witness 0 radioed me about trouble nearby.');
  for(let i=0;i<22;i++)ai.observe(i%2?'blast':'impact',[0,12,0]);
  ai.tick(2200,true);
  assert.equal(event('npc_roster').people[1].facts.length,16);
  assert.equal(radioFacts().length,1);
});
