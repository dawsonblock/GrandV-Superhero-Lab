import test from 'node:test';
import assert from 'node:assert/strict';
import {createHulkCombat} from './arena_hulk.mjs';

function stage(extraOps={}) {
  const hero={ped:1,team:'Heroes'},enemy={ped:2,team:'Police'},ally={ped:3,team:'Heroes'};
  const points=[[0,0,0],[2,0,0],[1,0,0]], hits=[], waves=[], leaps=[], clips=[];
  const state={grounded:true,phase:null,punchPhase:null,loaded:true,landing:true,canMove:true,car:null,roof:null,fistOffset:0};
  const crushed=[],events=[],rings=[],forces=[];
  const combat=createHulkCombat({position:ped=>points[ped-1],grounded:()=>state.grounded,
    face(){},play:(ped,dict,clip)=>{clips.push([dict,clip]);return state.loaded;},
    phase:(ped,dict,clip)=>clip==='landing_punch'?state.punchPhase:state.phase,
    ground:()=>-1,patrolTarget:()=>state.car,roofPoint:()=>state.roof,crush:car=>crushed.push(car.id),
    feetHeight:ped=>points[ped-1][2]-(state.bootOffset??.7),
    fist:ped=>points[ped-1].map((x,i)=>i===2?x-1+state.fistOffset:x),report:e=>events.push(e),
    hold:(ped,held)=>{state.held=held;},punchSurface:(ped,car,surface,fist)=>Math.hypot(fist[0]-surface[0],fist[1]-surface[1])<2?[fist[0],fist[1],surface[2]]:null,
    landingPoint:(ped,at,target)=>state.landing?target.slice():null,
    moveTo:(ped,point)=>{leaps.push(point);if(state.canMove)points[ped-1]=point;},
    groundStep:(ped,at,[dx,dy],step)=>state.canMove?(points[ped-1]=[at[0]+dx*step,at[1]+dy*step,at[2]]):at,
    clearHit:()=>!state.blocked,drawWave:(at,r)=>rings.push(r),
    strike:(at,target,damage,force,lift)=>{hits.push([target.ped,damage]);forces.push([force,lift]);},
    shockwave:(at,r)=>waves.push(r),...extraOps});
  return {hero,enemy,alive:[hero,enemy,ally],points,hits,waves,leaps,clips,state,combat,crushed,events,rings,forces};
}
test('hook requires its own playing clip, contact frame and melee range',()=>{
  const f=stage();const move=()=>f.combat.start(f.hero,f.enemy,0,0);
  f.state.loaded=false;assert.equal(move(),null);f.state.loaded=true;assert.equal(move(),'Heavy hook');
  assert.deepEqual(f.clips.at(-1),['gv_jacked_kyle','heavy_hook']);
  for(const phase of [null,.25,.49]){f.state.phase=phase;f.combat.tick(500,f.alive);}
  assert.equal(f.hits.length,0);f.state.phase=.51;f.combat.tick(610,f.alive);f.combat.tick(800,f.alive);
  assert.deepEqual(f.hits,[[2,110]]);
  const miss=stage();miss.combat.start(miss.hero,miss.enemy,0,0);miss.points[1]=[9,0,0];miss.state.phase=.6;
  miss.combat.tick(720,miss.alive);assert.equal(miss.hits.length,0);
});
test('the clap hits nearby enemies once and spares allies',()=>{
  const f=stage();assert.equal(f.combat.start(f.hero,f.enemy,1,0),'Thunderclap');
  f.state.phase=.54;f.combat.tick(860,f.alive);assert.equal(f.waves.length,0);
  f.state.phase=.56;f.combat.tick(900,f.alive);f.combat.tick(950,f.alive);
  assert.deepEqual(f.waves,[17]);assert.deepEqual(f.hits.map(h=>h[0]),[2]);
});
test('the high leap deals damage only when the animated fist reaches the surface',()=>{
  const f=stage();assert.equal(f.combat.start(f.hero,f.enemy,2,0),'Leaping ground smash');
  f.state.phase=.24;f.combat.tick(560,f.alive);assert.equal(f.leaps.length,1);assert.equal(f.hits.length,0);
  f.state.phase=null;f.combat.tick(1660,f.alive);
  assert.equal(f.points[0][2],30);assert.equal(f.hits.length,0);
  f.combat.tick(2320,f.alive);assert.equal(f.clips.at(-1)[1],'landing_punch');
  f.combat.tick(2770,f.alive);assert.equal(f.hits.length,0);
  f.state.punchPhase=.55;f.combat.tick(2940,f.alive);f.combat.tick(2990,f.alive);
  assert.deepEqual(f.waves,[12]);assert.deepEqual(f.hits.map(h=>h[0]),[2]);
});
test('Kyle tracks the moving cruiser, punches the roof once and skips missing cars',()=>{
  for(const lost of [false,true]){
    const f=stage(); f.state.car={id:83,model:'police'};f.state.roof=[20,0,1];
    f.points[1]=[90,0,0];
    assert.equal(f.combat.start(f.hero,f.enemy,2,0),'Patrol car smash');
    f.state.phase=.24; f.combat.tick(560,f.alive);f.combat.tick(1660,f.alive);
    f.state.roof=[29,0,1]; f.combat.tick(2320,f.alive);
    if(lost)f.state.roof=null;
    f.combat.tick(2770,f.alive);f.state.fistOffset=.8;f.state.bootOffset=0;
    f.state.punchPhase=.58; f.combat.tick(2950,f.alive);assert.deepEqual(f.waves,[]);
    f.combat.tick(2980,f.alive);f.combat.tick(3000,f.alive);
    assert.deepEqual(f.crushed,lost?[]:[83]);assert.deepEqual(f.waves,[12]);
    const punch=f.events.find(e=>e.type==='landing_punch');
    assert.equal(punch.target,lost?'ground':'patrol car');assert.ok(punch.rise>=30);
  }
});
test('the ground smash requires streamed ground, actual lift and a confirmed landing',()=>{
  for(const disabled of ['landing','canMove']){
    const f=stage();f.state[disabled]=false;f.combat.start(f.hero,f.enemy,2,0);
    f.state.phase=.24;
    for(const time of [560,1185,1850,1900,3500])f.combat.tick(time,f.alive);
    assert.deepEqual(f.waves,[]);
  }
});
test('stopping the round before fist contact releases Kyle without damaging the car',()=>{
  const f=stage();f.state.car={id:2,model:'police'};f.state.roof=[5,2,1];
  f.combat.start(f.hero,f.enemy,2,0);f.state.phase=.24;
  for(const t of [560,1660,2320,2770])f.combat.tick(t,f.alive);
  assert.equal(f.state.held,true);f.combat.clear();
  assert.equal(f.state.held,false);assert.equal(f.combat.jumpView(),undefined);
  assert.equal(f.crushed.length,0);
});
test('a stopped animation, overdue action or eliminated actor cannot deal a delayed hit',()=>{
  for(const reason of ['stopped','late','eliminated']){
    const f=stage();f.combat.start(f.hero,f.enemy,1,0);f.state.phase=reason==='stopped'?null:.75;
    f.combat.tick(reason==='late'?4000:900,reason==='eliminated'?[f.enemy]:f.alive);
    assert.equal(f.hits.length,0);
  }
});

test('Kyle uses his original Blender gaits between attacks and yields the animation slot to melee',()=>{
  const f=stage(), seen=[], stopped=[];
  let speed=4;
  const ops={position:id=>f.points[id-1],grounded:()=>true,speed:()=>speed,stop:(ped,dict,clip)=>stopped.push(clip),
    phase:()=>.25,play:(ped,dict,clip)=>{seen.push(clip);return true;}};
  const c=createHulkCombat(ops);
  f.hero.key='jackedkyle';f.hero.target=f.enemy.ped;f.points[1]=[10,0,0];
  c.tick(0,f.alive);c.tick(251,f.alive);speed=1;c.tick(502,f.alive);speed=0;c.tick(753,f.alive);
  f.points[1]=[2,0,0];c.tick(1004,f.alive);
  assert.deepEqual(seen,['kyle_run','kyle_walk','kyle_idle']);
  assert.deepEqual(stopped,['kyle_run','kyle_walk','kyle_idle']);
});

test('the stomp wave reaches distant officers later, hits each once and misses airborne targets',()=>{
  const f=stage();f.alive.push({ped:4,team:'Police'},{ped:5,team:'Police'});
  f.points.push([17,0,0],[2,0,8]);
  assert.equal(f.combat.start(f.hero,f.enemy,4,0),'Seismic stomp');
  f.state.phase=.5;f.combat.tick(1000,f.alive);assert.deepEqual(f.waves,[]);
  f.state.phase=.52;f.combat.tick(1100,f.alive);f.combat.tick(1250,f.alive);
  assert.deepEqual(f.hits.map(h=>h[0]),[2]);
  f.combat.tick(1720,f.alive);f.combat.tick(1900,f.alive);
  assert.deepEqual(f.hits.map(h=>h[0]),[2,4]);assert.deepEqual(f.waves,[12]);
  assert.equal(f.rings.at(-1),23);
});
test('rush closes real distance, checks obstruction and can shoulder each opponent only once',()=>{
  for(const blocked of [false,true]){
    const f=stage();f.points[1]=[15,0,0];f.points.push([7,0,0]);f.alive.push({ped:4,team:'Police'});
    f.state.blocked=blocked;f.state.canMove=!blocked;
    assert.equal(f.combat.start(f.hero,f.enemy,5,0),'Meteor rush');
    for(let t=0;t<1750;t+=50){f.state.phase=t/1800;f.combat.tick(t,f.alive);}
    assert.equal(f.points[0][0]>10,!blocked);assert.deepEqual(f.hits.map(h=>h[0]),blocked?[]:[4,2]);
  }
});
test('the combo lands separate punches with lift only on its uppercut and discards missed beats',()=>{
  for(const interrupted of [false,true]){
    const f=stage();assert.equal(f.combat.start(f.hero,f.enemy,6,0),'Wrecking combo');
    const phases=interrupted?[.15,.79,.81]:[.18,.30,.32,.54,.64,.79,.85];
    for(const phase of phases){f.state.phase=phase;f.combat.tick(phase*1900,f.alive);}
    assert.deepEqual(f.hits.map(h=>h[1]),interrupted?[68]:[24,32,68]);
    assert.deepEqual(f.forces.at(-1),[7,19]);
  }
});
test('a blocked or cancelled combo deals no damage',()=>{
  const f=stage();f.combat.start(f.hero,f.enemy,6,0);f.state.blocked=true;
  f.state.phase=.30;f.combat.tick(580,f.alive);f.combat.clear();
  f.state.blocked=false;f.state.phase=.8;f.combat.tick(1520,f.alive);
  assert.deepEqual(f.hits,[]);
});


test('Kyle never drives his boots through the street to align an unreachable hand',()=>{
  for(const exit of ['timeout','round stop','elimination']){
    const f=stage();
    f.state.fistOffset=4;f.state.bootOffset=.7;
    f.combat.start(f.hero,f.enemy,2,0);f.state.phase=.25;
    for(const t of [560,1500,2350,2760])f.combat.tick(t,f.alive);
    f.state.punchPhase=.65;
    for(let t=2780;t<3320;t+=20){
      f.combat.tick(t,f.alive);
      assert.ok(f.points[0][2]-.7>=-1.001,'boots must stay above the ground at -1');
    }
    assert.equal(f.waves.length,0);
    if(exit==='timeout')f.combat.tick(5100,f.alive);
    if(exit==='round stop')f.combat.clear();
    if(exit==='elimination')f.combat.tick(3350,[f.enemy]);
    assert.equal(f.state.held,false);
    assert.ok(f.points[0][2]>=0,'standing clearance must be restored before physics resumes');
  }
});


test('Kyle lowers the arc beneath an overpass and cancels a leap with no clear path',()=>{
  for(const ceiling of [16,2]){
    const f=stage({clearLeapStep:(_ped,a,b)=>Math.max(a[2],b[2])<ceiling});
    f.combat.start(f.hero,f.enemy,2,0);f.state.phase=.24;
    f.combat.tick(560,f.alive);f.combat.tick(1660,f.alive);
    if(ceiling===2){assert.equal(f.combat.jumpView(),undefined);assert.equal(f.leaps.length,0);}
    else{assert.equal(f.combat.jumpView().height,12);assert.equal(f.points[0][2],12);}
  }
});
