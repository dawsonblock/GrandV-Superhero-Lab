import test from 'node:test';
import assert from 'node:assert/strict';
import {createOfficerCase} from './arena_six_star.mjs';

test('city dispatch enrolls distant and newly streamed officers, keeps orders current and stands down',()=>{
  const world=new Map(),orders=[],releases=[],events=[];
  const add=id=>world.set(id,{model:400+id,dead:false,transport:'foot'});
  for(let id=1;id<=9;id++)add(id);
  world.get(8).transport='driver';
  const api={cityOfficers:()=>world.keys(),exists:ped=>world.has(ped),modelOf:ped=>world.get(ped).model,
    dead:ped=>world.get(ped).dead,confirmedDead:ped=>world.get(ped).dead,
    cityTransport:ped=>world.get(ped).transport,standDownCityOfficer:ped=>releases.push(ped),
    orderCityOfficer:(ped,player,goal,contact,transport)=>orders.push({ped,player,goal,contact,transport})};
  const c=createOfficerCase(api,e=>events.push(e));
  c.track(9,409); // The arena already owns this officer's orders.
  c.update(0,99);
  for(let i=1;i<=6;i++)world.get(i).dead=true;
  c.update(600,99);c.direct(600,99,[5,7,0],true);
  assert.deepEqual(orders.map(o=>[o.ped,o.transport]),[[7,'foot'],[8,'driver']]);
  c.update(1150,99);c.direct(1150,99,[6,7,0],true);assert.equal(orders.length,2);
  add(10);world.get(10).transport='heli';c.update(1800,99);c.direct(1800,99,[5,7,0],false);
  assert.deepEqual(orders.slice(2).map(o=>[o.ped,o.contact]),[[7,false],[8,false],[10,false]]);
  world.delete(7);c.update(2500,99);c.direct(2500,99,[5,7,0],false);
  assert.equal(c.deaths,6);
  assert.deepEqual(events.filter(e=>e.type==='city_dispatch').map(e=>e.responding),[2,3,2]);
  c.standDown();assert.deepEqual(releases,[8,10]);assert.ok(world.has(8)&&world.has(10));
});

test('an officer already observed on a calm street counts on the first wanted tick',()=>{
  let dead=false;
  const api={cityOfficers:()=>[5],exists:()=>true,modelOf:()=>6,confirmedDead:()=>dead,dead:()=>dead};
  const c=createOfficerCase(api,()=>{});
  c.update(0,1,false);dead=true;c.update(300,1,true);
  assert.equal(c.deaths,1);
});
