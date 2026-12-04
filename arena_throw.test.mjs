import test from 'node:test';
import assert from 'node:assert/strict';
import {createOfficerThrow} from './arena_throw.mjs';

function setup(){
  const hero={ped:1,team:'Heroes',name:'Kyle'},a={ped:2,team:'Police',name:'Officer 1'};
  const b={ped:3,team:'Police',name:'Officer 2'},ally={ped:4,team:'Heroes',name:'Ally'};
  const alive=[hero,a,b,ally],pos=[null,[0,0,0],[1.2,0,0],[9,0,0],[3,0,0]];
  const state={held:false,wall:false,events:[],damage:[],launched:[],drops:0};
  const toss=createOfficerThrow({
    position:id=>pos[id],torso:id=>pos[id],available:f=>!f.unavailable,face(){},velocityOf:()=>[0,0,0],
    clearHit:()=>!state.wall,grab:()=>state.held=true,attached:()=>state.held,
    drop:()=>{state.drops++;state.held=false;},launch:(f,v)=>state.launched.push(v),touching:()=>false,
    strike:(_,f,d)=>state.damage.push([f.name,d]),report:e=>state.events.push(e)
  });
  const tick=(t,phase)=>toss.tick(t,phase,alive,()=>pos[1]);
  return {hero,a,b,ally,alive,pos,state,toss,tick};
}
test('an officer needs another eligible officer with a clear throw line',()=>{
  const f=setup(),find=alive=>f.toss.findPair(f.hero,f.pos[1],alive,22);
  assert.deepEqual(find(f.alive),{victim:f.a,aim:f.b});
  assert.equal(find([f.a,f.ally]),null);
  f.b.unavailable=true;assert.equal(find(f.alive),null);
  f.b.unavailable=false;f.state.wall=true;assert.equal(find(f.alive),null);
});
test('a confirmed grab, release and travelled body are required for two-sided damage',()=>{
  const f=setup();f.toss.begin(f.hero,f.a,f.b);
  f.tick(200,.1);assert.equal(f.state.held,false);
  f.tick(650,.28);assert.equal(f.state.held,true);
  f.tick(1400,.58);assert.equal(f.state.launched.length,0);
  f.tick(1750,.74);assert.equal(f.state.held,false);assert.deepEqual(f.state.damage,[]);
  f.pos[2]=[5,0,1];assert.equal(f.tick(1880,null),false);
  f.pos[2]=[11,0,0];assert.equal(f.tick(2180,null),true);f.toss.cancel();
  assert.deepEqual(f.state.damage,[['Officer 2',95],['Officer 1',55]]);
  assert.deepEqual(f.state.events.map(e=>e.stage),['grab','release','impact']);assert.equal(f.state.drops,1);
});
test('a dodge or intervening cover leaves the second officer unharmed',()=>{
  for(const wall of [false,true]){
    const f=setup();f.toss.begin(f.hero,f.a,f.b);f.tick(650,.28);f.tick(1800,.75);
    if(!wall){f.pos[3]=[9,7,0];f.tick(1830,null);}else f.state.wall=true;
    f.pos[2]=[9,0,0];f.tick(2200,null);assert.equal(f.tick(3600,null),true);
    assert.deepEqual(f.state.damage,[]);
  }
});
test('losing a receiver or cancelling a hold releases the officer exactly once',()=>{
  for(const stopped of [false,true]){
    const f=setup();f.toss.begin(f.hero,f.a,f.b);f.tick(680,.31);
    if(!stopped){f.b.unavailable=true;assert.equal(f.tick(920,.46),true);}
    f.toss.cancel();f.toss.cancel();assert.equal(f.state.drops,1);
    assert.equal(f.state.launched.length,0);assert.deepEqual(f.state.damage,[]);
  }
});
test('Kyle can choose another pair when the closest officer has no clear path',()=>{
  const f=setup(),extra={name:'Officer 3',ped:5,team:'Police'};
  f.pos[5]=[12,0,0];
  f.alive.push(extra);f.a.unavailable=true;
  const pair=f.toss.findPair(f.hero,f.pos[1],f.alive,22);
  assert.equal(pair.victim,f.b);assert.equal(pair.aim,extra);
});
