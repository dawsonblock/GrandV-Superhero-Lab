import test from 'node:test';
import assert from 'node:assert/strict';
import {createFaceExchange} from './arena_face_exchange.mjs';

function setup(){
  const p=[0,1].map(id=>({entity:{id},label:'Witness '+id,action:'',available:true}));
  const positions=[[0,0,0],[4,0,0]],facing=[false,false],released=[],events=[],words=[],finished=[];
  let open=true;
  const x=createFaceExchange({
    position:id=>positions[id],living:()=>true,ready:()=>true,
    visible:()=>open,canWalk:()=>true,prepare(){},wait(){},walk(){},turn(){},
    facing:id=>facing[id],look(){},release:w=>released.push(w.label)
  },e=>events.push(e));
  return {p,positions,facing,released,events,words,finished,x,block:()=>{open=false;},
    start:()=>x.start(p[0],[p[1]],0,'warning',w=>words.push(w.label),(...args)=>finished.push(args))};
}
test('a warning is delivered once at speaking distance after both NPCs turn',()=>{
  const s=setup();assert.equal(s.start(),s.p[1]);
  s.facing.fill(true);s.x.tick(200,true);assert.deepEqual(s.words,[]);
  s.positions[0]=[2,0,0];s.x.tick(500,true);
  s.facing[1]=false;s.x.tick(700,true);assert.deepEqual(s.words,[]);
  s.facing[1]=true;s.x.tick(1000,true);s.x.tick(1150,true);
  assert.deepEqual(s.words,['Witness 1']);assert.equal(s.events[0].metres,2);
  assert.equal(s.x.owns(0),true);s.x.tick(2500,true);assert.equal(s.x.owns(0),false);
  assert.equal(s.finished[0][2],s.p[1]);
});
test('a wall, a fleeing listener, or ending the round prevents a false personal report',()=>{
  for(const reason of ['wall','flee','end']){
    const s=setup();s.start();
    if(reason==='wall')s.block();
    if(reason==='flee')s.p[1].action='flee';
    s.x.tick(200,reason!=='end');
    assert.deepEqual(s.words,[]);assert.equal(s.x.owns(0),false);
    if(reason==='flee')assert.equal(s.p[1].action,'flee');
    assert.equal(s.finished[0][2],null);
  }
});
