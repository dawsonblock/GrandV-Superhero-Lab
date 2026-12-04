import test from 'node:test';
import assert from 'node:assert/strict';
import {ArenaController} from './arena_controller.mjs';

const roster = ['Batman','Superman','Wonder Woman'].map((name,i)=>({name,hash:i+2,key:name.toLowerCase().replaceAll(' ',''),model:'model'+i}));
function setup(heroes=roster,policeHash=null,tacticalHash=null,dailyLife=false,showdown=false) {
  const entities=new Map(), events=[], attacks=[], released=[];
  let nextID=10;
  const api={
    lighting:{setNatural(){}},
    requestModel(){},releaseModel(m){released.push(m);},modelLoaded(){return true;},
    createTeams(){this.groupsActive=true;},removeTeams(){this.groupsActive=false;},
    startPursuit(id){this.pursuit=id;return 5;},maintainPursuit(){return 5;},replenishPursuit(){},endPursuit(){this.pursuit=null;},
    player(){return 1;}, exists(p){return p===1||entities.has(p);},
    spawnPosition(p,x,y){return {x,y,z:1};},
    spawn(hash){const id=++nextID;entities.set(id,{hash,hp:200,owned:false});return id;},
    prepare(id){entities.get(id).owned=true;},health(id){return entities.get(id).hp;},
    confirmedDead:id=>entities.get(id).hp<=0,cityOfficers:()=>[],
    onScreen(){return true;},dead(id){return entities.get(id).hp<=100;},
    modelOf(id){return entities.get(id).hash;},isMission(id){return entities.get(id).owned;},
    attack(a,b){attacks.push([a,b]);},special(){return 'move';},remove(id){entities.delete(id);}
  };
  api.scene={
    locationOf:()=>[0,0,0],seesManhuntPoint:()=>true,preloadMovement(){},models:[],streetCenter(){return [0,0,0];},place:(p,x,y)=>({x,y,z:0}),
    spawnStreet(){return {civilian:8,vehicle:6,prop:6};},
    follow(f){this.subject=f;},holdBattlefield(center){this.subject=null;this.battlefield=center;},followResident(id){this.watched=id;return true;},cameraInfo(){return {rendering:!this.closed};},
    frame(){},usePower(){return 'move';},close(){this.closed=true;},totals(){return {killed:0,wrecks:0};}
  };
  const match=new ArenaController(api,heroes,e=>events.push(e),policeHash,null,tacticalHash,dailyLife,showdown);
  match.start(0);
  return {api,match,entities,events,attacks,released};
}
test('three fighters target one another, retarget after an elimination and crown the last survivor',()=>{
  const f=setup();f.match.tick(10);
  assert.deepEqual(f.attacks,[[11,12],[12,13],[13,11]]);
  f.entities.get(12).hp=100;f.match.tick(1000);
  assert.deepEqual(f.attacks.at(-1),[11,13]);
  f.entities.get(13).hp=0;f.match.tick(2000);
  assert.equal(f.events.find(e=>e.type==='result').winner,'Batman');
  assert.equal(f.match.state,'aftermath');f.match.tick(120001);
  assert.equal(f.entities.size,3);assert.deepEqual(f.api.scene.battlefield,[0,0,0]);f.match.stop();
  assert.equal(f.entities.size,0);assert.equal(f.events.filter(e=>e.type==='removed').length,3);
  assert.deepEqual(f.released,[2,3,4]);
});
for(const selection of [[0,1],[0,2],[1,2]]) test('duel '+selection.join('/')+' continues until elimination or stop',()=>{
  const f=setup(selection.map(i=>roster[i]));f.match.tick(1);f.match.tick(8000);f.match.tick(61000);
  assert.deepEqual(f.attacks,[[11,12],[12,11]]);assert.equal(f.match.state,'fighting');
  assert.equal(f.events.filter(e=>e.type==='spawn').length,2);
  assert.equal(f.events.filter(e=>e.type==='result').length,0);f.match.stop();
  assert.equal(f.entities.size,0);
});
test('a fighter stays eliminated even if health recovers, and the camera switches to a survivor',()=>{
  const f=setup(); f.match.setView('batman'); f.match.tick(1);
  assert.equal(f.api.scene.subject.name,'Batman'); f.entities.get(11).hp=0; f.match.tick(500);
  assert.notEqual(f.api.scene.subject.name,'Batman'); f.entities.get(11).hp=200; f.match.tick(1000);
  assert.deepEqual(f.match.alive.map(h=>h.name),['Superman','Wonder Woman']);
  assert.equal(f.events.filter(e=>e.type==='knockout').length,1);
  assert.equal(f.events.filter(e=>e.type==='spawn').length,3);
  assert.throws(()=>f.match.start(1100),/already started/);
});
test('automatic and pinned spectator views stay on combatants until stop',()=>{
  const f=setup(); f.match.tick(1); assert.equal(f.api.scene.subject.name,'Batman');
  f.match.tick(7800); assert.equal(f.api.scene.subject.name,'Superman');
  f.match.setView('wonderwoman'); f.match.tick(8000); assert.equal(f.api.scene.subject.name,'Wonder Woman');
  f.match.tick(60000);assert.equal(f.api.scene.subject.name,'Wonder Woman');f.match.stop();
  assert.equal(f.events.filter(e=>e.type==='camera_released').length,1);
  assert.equal(f.api.scene.closed,true);
});
test('missing model identifies the failed fighter, never falls back to stock',()=>{
  const f=setup();f.api.modelLoaded=h=>h!==roster[2].hash;f.match.tick(1);
  assert.throws(()=>f.match.tick(60000),/Wonder Woman/);
  f.match.stop();assert.equal(f.entities.size,0);assert.equal(f.released.length,3);
});
test('cleanup preserves a handle whose model changed',()=>{
  const f=setup();f.match.tick(1);f.entities.get(11).hash=999;
  assert.throws(()=>f.match.stop(),/Lost ownership/);assert.deepEqual([...f.entities.keys()],[11]);
});
test('an unexpected spawn model stops the round and cleans the created entities',()=>{
  const f=setup();const spawn=f.api.spawn;f.api.spawn=h=>spawn(h===3?55:h);
  assert.throws(()=>f.match.tick(1),/different model for Superman/);
  f.match.stop();assert.equal(f.entities.size,0);assert.equal(f.attacks.length,0);
});

test('all three heroes fight six police as allies, retarget surviving opponents, then win and clean up',()=>{
  const f=setup(roster,9);f.match.tick(1);
  const heroes=new Set([11,12,13]),officers=[14,15,16,17,18,19];
  assert.equal(f.api.groupsActive,true);
  assert.equal(f.entities.size,9);
  assert.equal(f.attacks.length,9);
  assert.ok(f.attacks.every(([a,b])=>heroes.has(a)!==heroes.has(b)));
  f.entities.get(14).hp=0;f.entities.get(11).hp=0;f.match.tick(501);
  assert.equal(f.match.state,'fighting');
  assert.ok(f.match.alive.every(h=>h.target!==14 && h.target!==11));
  for(const id of officers)f.entities.get(id).hp=0;
  f.match.tick(1001);
  assert.equal(f.events.find(e=>e.type==='result').winner,'Heroes');
  f.match.tick(75001);assert.equal(f.entities.size,9);assert.equal(f.api.groupsActive,true);
  f.match.stop();assert.equal(f.entities.size,0);assert.equal(f.api.groupsActive,false);
});
test('police can win when no heroes remain and receive no hero powers',()=>{
  const f=setup(roster,9);f.match.tick(1);f.match.tick(6000);
  assert.equal(f.events.filter(e=>e.type==='move').length,3);
  for(const id of [11,12,13])f.entities.get(id).hp=0;
  f.match.tick(6500);assert.equal(f.events.find(e=>e.type==='result').winner,'Police');
  f.match.stop();assert.equal(f.api.groupsActive,false);
});
test('five stars apply to Kyle alone and end on elimination or manual stop',()=>{
  const h={key:'jackedkyle',name:'Jacked Kyle',hash:8};
  for(const outcome of ['stop','win','lose']){
    const f=setup([h],9,10);
    f.match.tick(0);const [kyle,...officers]=f.match.peds;
    assert.deepEqual(officers.map(p=>p.hash),[9,9,10,10,10,10]);
    assert.equal(f.api.pursuit,kyle.ped);
    assert.ok(officers.every(p=>p.target===kyle.ped));
    assert.equal(f.events.find(e=>e.type==='wanted').stars,5);
    if(outcome!=='stop'){
      for(const p of outcome==='win'?officers:[kyle])f.entities.get(p.ped).hp=0;
      f.match.tick(501);
      if(outcome==='win'){
        assert.equal(f.match.state,'fighting');
        assert.equal(f.events.filter(e=>e.type==='six_star').length,1);
        const reserve=f.match.peds.slice(7);
        assert.equal(reserve.length,4);
        assert.ok(reserve.every(p=>p.tactical && p.target===kyle.ped));
        for(const p of reserve)f.entities.get(p.ped).hp=0;
        f.match.tick(1001);
      }
      assert.equal(f.events.find(e=>e.type==='result').winner,outcome==='win'?'Jacked Kyle':'Police');
      assert.equal(f.api.pursuit,null);
      assert.equal(f.events.filter(e=>e.type==='spawn').length,outcome==='win'?11:7);
    }
    f.match.stop();assert.equal(f.api.pursuit,null);assert.equal(f.entities.size,0);
  }
});
test('spawn retries another street location when the initial terrain is unusable',()=>{
  const f=setup(roster,9);
  const attempts=[];
  f.api.scene.streetCenter=(p,attempt)=>{attempts.push(attempt);return [attempt*40,0,0];};
  f.api.scene.place=(c,x,y)=>c[0]>0 && Math.abs(y)<=14?{x:c[0]+x,y,z:0}:null;
  f.match.tick(1);f.match.tick(99);
  assert.deepEqual(attempts,[0]);assert.equal(f.entities.size,0);
  f.match.tick(275);assert.deepEqual(attempts,[0,1]);assert.equal(f.match.state,'fighting');
  assert.equal(f.entities.size,9);assert.deepEqual(f.match.center,[40,0,0]);f.match.stop();
});

test('double knockout holds the arena indefinitely and produces one result',()=>{
  const f=setup(roster.slice(0,2));f.match.tick(0);
  for(const entity of f.entities.values())entity.hp=0;
  for(const now of [250,10000,20000,3600000])f.match.tick(now);
  assert.equal(f.match.state,'aftermath');assert.deepEqual(f.api.scene.battlefield,[0,0,0]);
  assert.ok(f.events.filter(e=>e.type==='camera').every(e=>e.name!=='Player'));
  assert.equal(f.events.filter(e=>e.type==='result').length,1);
  assert.equal(f.events.filter(e=>e.type==='done').length,0);
  f.match.stop();assert.equal(f.entities.size,0);assert.equal(f.api.scene.closed,true);
});

test('Jacked Kyle has a distinct spawn slot and camera target in four-way and team fights',()=>{
  const four=[...roster,{key:'jackedkyle',name:'Jacked Kyle',hash:8}];
  for(const police of [null,9]){
    const f=setup(four,police),positions=[];
    f.api.scene.place=(center,x,y)=>{positions.push([x,y]);return {x,y,z:1};};
    f.match.setView('jackedkyle');f.match.tick(1);
    assert.equal(new Set(positions.map(String)).size,police?10:4);
    assert.equal(f.events.filter(e=>e.type==='spawn').length,police?10:4);
    assert.equal(f.api.scene.subject.key,'jackedkyle');
    const kyle=f.match.peds.find(p=>p.key==='jackedkyle');
    assert.notEqual(kyle.team,f.match.peds.find(p=>p.ped===kyle.target).team);
    f.match.stop();assert.equal(f.entities.size,0);
  }
});

test('Daily life stages a peaceful street and follows the selected resident until stopped',()=>{
  const f=setup([],null,null,true);
  f.match.resident=4;f.match.tick(1);f.match.tick(90000);
  assert.equal(f.match.state,'daily');assert.equal(f.api.scene.watched,4);
  assert.deepEqual(f.attacks,[]);assert.equal(f.events.some(e=>e.type==='result'),false);
  f.match.stop();assert.equal(f.match.state,'done');assert.equal(f.api.scene.closed,true);
});
test('officers finish a squad movement before reacquiring a living combat target',()=>{
  const f=setup(roster,9);
  f.match.tick(1);
  const officer=f.match.peds.find(p=>p.team==='Police');
  const prior=officer.target;
  officer.target=null;
  f.api.scene.officerBusy=ped=>ped===officer.ped;
  f.entities.get(prior).hp=0;
  f.match.tick(301);
  assert.equal(officer.target,null);
  f.api.scene.officerBusy=()=>false;
  f.match.tick(601);
  assert.ok(officer.target && officer.target!==prior);
  assert.deepEqual(f.attacks.at(-1).slice(0,1),[officer.ped]);
});
test('the witness close-up is opt-in, keeps combat running, and restores the chosen fighter when the witness disappears',()=>{
  const f=setup();f.match.setView('batman',20);f.match.tick(1);
  const scene=f.api.scene, requests=[];
  scene.faceWitness=(id,now)=>{requests.push(id);return now<800?'Bystander 1':null;};
  assert.deepEqual(requests,[]);
  f.match.faceId=1;f.match.tick(401);
  assert.equal(f.match.state,'fighting');
  assert.equal(f.events.filter(e=>e.type==='camera').at(-1).name,'Bystander 1');
  f.match.tick(801);f.match.tick(1050);
  assert.equal(f.events.filter(e=>e.type==='face_view_unavailable').length,1);
  const camera=f.events.filter(e=>e.type==='camera').at(-1);
  assert.equal(camera.name,'Batman');assert.equal(camera.distance,20);
});

test('a mixed patrol keeps the four tactical slots in a five-star pursuit',()=>{
  const kyle={key:'jackedkyle',name:'Jacked Kyle',hash:8};
  const f=setup([kyle],[91,92,93],10);
  f.match.tick(1);
  assert.deepEqual(f.match.peds.slice(1).map(p=>p.hash),[91,92,10,10,10,10]);
  assert.deepEqual(f.match.peds.slice(1).map(p=>p.tactical),[false,false,true,true,true,true]);
});

test('Kyle keeps fighting a responding city officer after the reserve falls and returns the officer to the city',()=>{
  const kyle={key:'jackedkyle',name:'Jacked Kyle',hash:8};
  const {match,entities,api,events}=setup([kyle],9,10);
  match.tick(1);
  const cityPed=901;
  entities.set(cityPed,{hash:91,hp:240,owned:false});
  api.cityOfficers=()=>[cityPed];
  api.cityTransport=()=> 'foot';
  const orders=[],releases=[];
  api.orderCityOfficer=(ped,player)=>orders.push([ped,player]);
  api.standDownCityOfficer=ped=>releases.push(ped);
  for(const f of match.peds.slice(1))entities.get(f.ped).hp=0;
  match.tick(700);
  for(const f of match.peds.slice(7))entities.get(f.ped).hp=0;
  match.tick(1500);
  assert.equal(match.state,'fighting');
  assert.equal(match.peds[0].target,cityPed);
  assert.equal(events.some(e=>e.type==='result'),false);
  assert.deepEqual(orders,[[cityPed,match.peds[0].ped]]);
  match.stop();
  assert.deepEqual(releases,[cityPed]);assert.equal(entities.size,1);
});


test('Showdown rotates all four rivals and preserves the free view through eliminations and victory',()=>{
  const heroes=[...roster,{key:'jackedkyle',name:'Jacked Kyle',hash:8}];
  const f=setup(heroes,null,null,false,true);
  const frames=[],placements=[];
  f.api.scene.freeView=(center,input,now)=>frames.push({center,input,now});
  f.api.scene.place=(center,x,y)=>{placements.push([x,y]);return {x,y,z:0};};
  f.api.scene.spawnStreet=(_center,peaceful,showdown)=>{
    assert.equal(peaceful,false);assert.equal(showdown,true);return {perimeter:16};
  };
  f.api.scene.faceWitness=()=>assert.fail('Manual camera yielded to an interview');
  f.match.faceId=5;f.match.setView('free');f.match.tick(1);
  assert.deepEqual(placements,[[-11,-8],[11,8],[-11,8],[11,-8]]);
  for(const time of [7500,15000])f.match.tick(time);
  for(const hero of f.match.peds){
    const victims=f.attacks.filter(([attacker])=>attacker===hero.ped).map(([,defender])=>defender);
    assert.equal(new Set(victims).size,3);assert.ok(!victims.includes(hero.ped));
  }
  for(const id of [11,13,14])f.entities.get(id).hp=0;
  f.match.tick(15500);f.match.tick(17500);
  assert.equal(f.events.find(e=>e.type==='result').winner,'Superman');
  assert.equal(f.events.filter(e=>e.type==='spawn').length,4);
  assert.equal(f.events.filter(e=>e.type==='camera').at(-1).state,'aftermath');
  assert.equal(frames.at(-1).now,17500);
  assert.ok(f.events.filter(e=>e.type==='camera').every(e=>e.name==='Free camera'));
  f.match.stop();assert.equal(f.entities.size,0);
});

test('Showdown waits for Kyle to finish an authored move before issuing his new combat task',()=>{
  const f=setup([...roster,{key:'jackedkyle',name:'Jacked Kyle',hash:8}],null,null,false,true);
  f.match.tick(1);
  const kyle=f.match.peds.at(-1),first=kyle.target;
  f.api.scene.kyleBusy=()=>true;
  f.match.tick(8000);
  assert.equal(kyle.target,first);
  assert.equal(f.attacks.filter(([attacker])=>attacker===kyle.ped).length,1);
  f.api.scene.kyleBusy=()=>false;
  f.match.tick(8500);
  assert.notEqual(kyle.target,first);
});
