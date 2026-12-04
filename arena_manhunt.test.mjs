import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaManhunt} from './arena_manhunt.mjs';
import {modelHash} from './arena_scene.mjs';

function setup(start,previous=0){
  const peds=new Map(),events=[],routes=[],released=[];
  let serial=10;
  const api={stars:previous,pos:[0,0,0],seen:false,vehicle:0,shot:false,civilian:0,
    wanted(){return this.stars;},applyWanted(n){this.stars=n;return n;},
    shooting(){return this.shot;},beingArrested(){return false;},vehicleOf(){return this.vehicle;},
    civilianWitness(){return this.civilian;},player(){return 1;},exists:id=>id===1||peds.has(id),
    dead:id=>peds.get(id)?.dead||false,isMission:id=>peds.get(id)?.owned,modelOf:id=>peds.get(id).hash,
    pedModelAvailable:()=>true,modelLoaded:()=>true,requestModel(){},releaseModel:h=>released.push(h),
    spawn(hash){const id=++serial;peds.set(id,{hash});return id;},prepare(id){peds.get(id).owned=true;},
    remove:id=>peds.delete(id),attack(){},searchPoint(id,point){routes.push(point.slice());},
    cityOfficers:()=>[],confirmedDead:id=>peds.get(id)?.dead||false,
    officerAccuracy:()=>45,officerMovement:()=>2};
  api.scene={locationOf:()=>api.pos.slice(),seesManhuntPoint:()=>api.seen,place:()=>({x:0,y:0,z:0})};
  const mode=new ArenaManhunt(api,e=>events.push(e),start);mode.start();
  return {api,mode,peds,events,routes,released};
}
test('unseen gunfire does not create heat and a new witnessed report can raise one native star',()=>{
  const {api,mode,events}=setup(0);api.shot=true;mode.tick(0);
  assert.equal(api.stars,0);api.civilian=50;mode.tick(400);
  assert.equal(api.stars,1);assert.equal(events.at(-1).weaponHeat,true);
  mode.tick(1000);assert.equal(api.stars,1);
  mode.tick(7600);assert.equal(api.stars,2);
  assert.equal(events.filter(e=>e.type==='manhunt_report').length,2);
});
test('a last-seen vehicle is identified only on actual reacquisition; an unseen position stays private',()=>{
  const {api,mode,events,routes}=setup(1);mode.tick(0);api.vehicle=14;api.seen=true;mode.tick(800);
  assert.equal(events.at(-1).vehicleHeat,true);
  api.seen=false;api.pos=[80,0,0];mode.tick(4100);
  assert.deepEqual(routes.at(-1),[0,0,0]);assert.equal(events.at(-1).phase,'Searching');
  api.vehicle=15;api.seen=true;mode.tick(4700);assert.equal(api.stars,1);
  api.seen=false;mode.tick(8200);api.seen=true;mode.tick(8900);assert.equal(api.stars,2);
  mode.tick(9500);assert.equal(api.stars,2);
});
test('response scales to six distinct patrol and SWAT slots, never replacing a fallen unit in a case',()=>{
  const {api,mode,peds,events,released}=setup(5,2);
  for(let now=0;now<=8000;now+=700)mode.tick(now);
  const dispatch=events.filter(e=>e.type==='manhunt_dispatch');
  assert.deepEqual(dispatch.map(e=>e.profile),['Patrol','Patrol','Patrol','Patrol','SWAT','SWAT']);
  peds.values().next().value.dead=true;mode.tick(9000);assert.equal(peds.size,6);
  assert.equal(events.filter(e=>e.type==='manhunt_dispatch').length,6);
  api.stars=0;mode.tick(10000);assert.equal(peds.size,0);assert.equal(events.at(-1).phase,'Clear');
  assert.equal(events.at(-1).weaponHeat,false);
  mode.stop();assert.equal(api.stars,2);assert.equal(released.length,3);
});
test('stopping skips a recycled entity and honors existing native heat above the selected starting level',()=>{
  const {api,mode,peds}=setup(1,4);mode.tick(0);
  assert.equal(api.stars,4);
  peds.values().next().value.hash=modelHash('unrelated');
  mode.stop();assert.equal(peds.size,1);assert.equal(api.stars,4);
});

test('six confirmed deaths escalate a one-star case, dispatch four new SWAT and reset on escape',()=>{
  const {api,mode,peds,events}=setup(1);
  for(let i=0;i<6;i++){
    mode.tick(i*1400);
    [...peds.values()].filter(p=>!p.dead)[0].dead=true;
    mode.tick(i*1400+700);
    assert.equal(mode.case.deaths,i+1);
    assert.equal(api.stars,Math.min(5,i+2));
    assert.equal(mode.case.escalated,i===5);
  }
  for(let t=8400;t<15000;t+=700)mode.tick(t);
  assert.equal(events.filter(e=>e.type==='six_star').length,1);
  assert.deepEqual(events.filter(e=>e.type==='manhunt_dispatch' && e.unit>6).map(e=>e.profile),Array(4).fill('SWAT'));
  assert.equal(events.at(-1).stars,6);
  api.stars=0;mode.tick(16000);assert.equal(mode.case.deaths,0);assert.equal(peds.size,0);
  assert.equal(events.at(-1).stars,0);
});
test('previously dead and despawned ambient officers do not count, one observed death counts once',()=>{
  const {api,mode,peds}=setup(1);
  peds.set(40,{hash:200,dead:true});peds.set(41,{hash:201});peds.set(42,{hash:202});
  api.cityOfficers=()=>[...peds.keys()].filter(k=>k>=40);
  mode.tick(0);peds.delete(42);peds.get(41).dead=true;
  mode.tick(800);mode.tick(1600);assert.equal(mode.case.deaths,1);
});
