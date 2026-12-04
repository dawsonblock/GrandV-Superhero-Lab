import test from 'node:test';
import assert from 'node:assert/strict';
import {createCivilianRoutines} from './arena_routines.mjs';

function street(n=6){
  const people=Array.from({length:n},(_,i)=>({id:i+1,entity:{id:i+1},label:'Bystander '+(i+1),role:'Civilian',available:true,memory:[],action:''}));
  const pos=new Map(people.map(w=>[w.id,[0,0,0]])),walks=new Map(),using=new Map(),chat=[],clears=[];
  const goal=(kind,id,alt=false)=>({point:[kind==='shop'?30:kind==='work'?15:45,(id%2)*(alt?1.5:.8),0],face:[0,0,0]});
  const ai=createCivilianRoutines({
    position:id=>pos.get(id),ready:()=>true,hour:()=>0,destination:goal,usable:()=>true,
    walk:(id,p)=>walks.set(id,p),clear:id=>{clears.push(id);using.delete(id);},
    perform:()=>{},performing:(id,k)=>using.get(id)===k,chat:(a,b)=>chat.push([a,b]),facing:()=>true
  },()=>{});
  return {people,pos,walks,using,chat,clears,plan:()=>ai.nextChoice(),tick:t=>ai.tick(people,t),arrive:id=>pos.set(id,walks.get(id))};
}
test('walking, arriving, and actually performing a routine are distinct',()=>{
  const f=street();f.tick(0);
  assert.deepEqual(f.people.map(w=>w.routine),['work_travel','work_travel','shop_travel','shop_travel','meet_travel','meet_travel']);
  f.arrive(1);f.arrive(3);f.tick(800);
  assert.equal(f.people[0].routine,'work_arrived');assert.equal(f.people[2].routine,'shop_arrived');
  f.using.set(1,'work');f.using.set(3,'shop');f.tick(1600);
  assert.equal(f.people[0].routine,'work_active');assert.equal(f.people[2].routine,'shop_active');
});
test('friends wait for each other, and a missing partner cannot remain in conversation',()=>{
  const f=street();f.tick(0);f.arrive(5);f.tick(800);
  assert.equal(f.people[4].routine,'meet_arrived');assert.deepEqual(f.chat,[]);
  f.arrive(6);f.tick(1600);f.tick(2400);
  assert.equal(f.people[4].routine,'meet_active');assert.equal(f.people[4].friend,'Bystander 6');
  assert.deepEqual(f.chat.sort(),[[5,6],[6,5]]);
  f.people[5].available=false;f.tick(3200);
  assert.equal(f.people[4].routine,'shop_travel');assert.equal(f.people[4].friend,null);
  assert.equal(f.people[5].routine,'');
});
test('danger suspends the errand, leaves flight in control, and allows it to resume once safe',()=>{
  const f=street();f.tick(0);const w=f.people[0];w.memory.push({time:400});f.tick(800);
  assert.equal(w.routine,'');assert.deepEqual(f.clears,[1]);w.action='flee';f.tick(7000);
  assert.equal(w.routine,'');assert.deepEqual(f.clears,[1]);w.action='';f.tick(8000);
  assert.equal(w.routine,'work_travel');
});
test('blocked walkers retry and never report arriving or shopping while stationary',()=>{
  const f=street();for(const now of [0,6000,12000])f.tick(now);
  assert.equal(f.people[2].routine,'');f.tick(16000);assert.equal(f.people[2].routine,'shop_travel');
});
test('a completed visit advances to another daily activity',()=>{
  const f=street(2);f.tick(0);f.arrive(1);f.arrive(2);f.tick(800);f.using.set(1,'work');f.using.set(2,'work');f.tick(1600);
  f.tick(26000);assert.equal(f.people[0].routine,'shop_travel');
});
test('a local model can choose the pair’s next visit, and a delayed choice cannot override danger',()=>{
  for(const interrupted of [false,true]){
    const f=street(2);f.tick(0);f.arrive(1);f.arrive(2);f.tick(800);
    f.using.set(1,'work');f.using.set(2,'work');f.tick(1600);f.tick(20000);
    const offer=f.plan();
    assert.deepEqual(offer.options,['shop','meet']);
    if(interrupted){f.people[0].memory.push({time:20100});f.tick(20300);}
    offer.accept('meet');
    f.tick(26000);
    assert.equal(f.people[1].routine,interrupted?'work_active':'meet_travel');
  }
});
