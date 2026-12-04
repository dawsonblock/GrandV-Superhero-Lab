import test from 'node:test';
import assert from 'node:assert/strict';
import {createArenaSquad} from './arena_squad.mjs';

function setup(){
  const people=[0,1,2,3,4].map(id=>({entity:{id},id,label:'Officer '+id,role:'Officer',available:true,memory:[],action:'',acted:0,until:0}));
  const pos=[[0,0,0],[1,0,0],[2,0,0],[42,0,0],[3,0,0]];
  const locked=new Set([4]), walks=[],stops=[],events=[],reports=[];
  const squad=createArenaSquad({
    ready:id=>!locked.has(id),living:w=>people[w.id].available,position:id=>pos[id],
    destination:(ped,danger,reserved,side,alternate)=>{
      const point=[5*side,alternate?5:0,0];
      return reserved.some(p=>Math.hypot(p[0]-point[0],p[1]-point[1])<3.5)?null:point;
    },
    walk:(id,p)=>walks.push([id,p]),stop:id=>stops.push(id)
  },e=>events.push(e));
  const tick=(now,fight=true)=>squad.tick(people,now,fight,(w,r,f)=>reports.push([w.id,r.id,f.id]));
  return {people,pos,locked,walks,stops,events,reports,squad,tick};
}
test('a firsthand report mobilizes two nearby officers to different points and leaves held and distant officers alone',()=>{
  const f=setup();
  const incident={id:5,time:1000,point:[0,-4,0],sense:'told'};
  f.people[0].memory=[incident];f.tick(1000);
  assert.deepEqual(f.walks,[]);
  f.people[0].memory=[{...incident,sense:'heard'}];f.tick(1300);
  assert.deepEqual(f.walks,[[1,[5,0,0]],[2,[-5,0,0]]]);assert.deepEqual(f.reports,[[1,0,5],[2,0,5]]);
  f.pos[1]=[5,0,0];f.tick(1550);
  assert.equal(f.squad.owns(1),false);
  assert.equal(f.events.at(-1).reason,'arrived');assert.equal(f.events.at(-1).metres,4);
  f.locked.add(2);f.tick(1800);
  assert.equal(f.squad.owns(2),false);assert.equal(f.events.at(-1).reason,'interrupted');
  assert.deepEqual(f.stops,[]);assert.equal(f.walks.length,2);
});
test('an obstructed responder gets one alternate, then releases its task; ending the fight cancels active orders',()=>{
  const f=setup();f.people[0].memory=[{id:6,time:0,point:[0,0,0],sense:'saw'}];
  f.tick(0);f.tick(2300);f.tick(4800);
  assert.equal(f.walks.length,4);
  assert.equal(f.squad.owns(1),false);assert.equal(f.events.at(-1).reason,'route ended');
  f.people[0].memory=[{id:7,time:9000,point:[0,0,0],sense:'saw'}];
  f.tick(9000);f.tick(9100,false);
  assert.deepEqual(f.stops,[1,2]);assert.equal(f.squad.owns(2),false);
});
