import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseGroundMove, createGroundMovement, leadPoint } from './arena_movement.mjs';

test('hero, opponent range and pressure change the maneuver',()=>{
  assert.equal(chooseGroundMove('batman',22,0,false,null),'grapple');
  assert.equal(chooseGroundMove('batman',6,0,false,null),'roll');
  assert.equal(chooseGroundMove('batman',6,0,true,null),'escape');
  assert.equal(chooseGroundMove('wonderwoman',18,0,false,null),'bound');
  assert.equal(chooseGroundMove('wonderwoman',18,0,false,'bound'),'sprint');
  assert.equal(chooseGroundMove('wonderwoman',6,0,true,'sprint'),'pivot');
});
test('air pursuit predicts moving enemies and caps erratic target velocity',()=>{
  assert.deepEqual(leadPoint([1,2,3],[0,4,9],0.5),[1,4,3]);
  assert.deepEqual(leadPoint([1,2,3],[1000,0,9],0.7),[6,2,3]);
});

function street(){
  const f={p:[0,0,1],blocked:false,ledge:false,down:false,drives:[],events:[],stops:0};
  const hero={key:'batman',name:'Batman',ped:1}, target={ped:2};
  const api={health:()=>300,dead:()=>false,clipSegment:(a,b)=>f.blocked?a:b,
    playPose:()=>true,isPlayingPose:()=>true,stopPose:()=>f.stops++};
  const ops={ground:()=>f.ledge?null:0,face(){},velocity:(_,x,y,z)=>f.drives.push([x,y,z]),
    velocityOf:()=>[0,0,0],airborne:()=>false,down:()=>f.down,shooting:()=>false,
    position:ped=>ped===1?f.p:[18,0,1],cable(){}};
  f.control=createGroundMovement(api,ops,(...e)=>f.events.push(e));
  f.tick=(time,enemy=target)=>f.control.tick(time,hero,enemy);
  return f;
}
test('solid obstacles, missing ground and knockdowns prevent a scripted launch',()=>{
  const f=street();f.blocked=true;f.tick(0);f.blocked=false;f.ledge=true;f.tick(500);
  f.ledge=false;f.down=true;f.tick(1000);assert.equal(f.drives.length,0);
  f.down=false;f.tick(1400);assert.ok(f.drives.at(-1)[2]>0);
});
test('a maneuver reports measured travel once and releases animation on retarget',()=>{
  const f=street();f.tick(0);f.tick(100);assert.equal(f.events.length,0);
  f.p=[3,0,2];f.tick(220);f.tick(300);assert.equal(f.events.length,1);
  assert.equal(f.events[0][1],'Grapnel glide');assert.equal(f.events[0][5],true);
  const count=f.drives.length;f.tick(400,{ped:3});
  assert.equal(f.stops,1);assert.equal(f.drives.length,count);
});
