import { createOfficerThrow } from './arena_throw.mjs';
export const hulkDictionary = 'gv_jacked_kyle';
const leapHeight=30, flightMs=2200, punchMs=1200;
const hulkMoves = [
  {clip:'heavy_hook', name:'Heavy hook', seconds:1.2, contact:0.50, range:3.6},
  {clip:'thunderclap', name:'Thunderclap', seconds:1.6, contact:0.55, range:17},
  {clip:'leap_smash', name:'Leaping ground smash', seconds:2.3, contact:0.22, range:32},
  {clip:'officer_throw', name:'Officer toss', seconds:2.4, contact:0.24, range:22},
  {clip:'seismic_stomp', name:'Seismic stomp', seconds:2.1, contact:0.51, range:23},
  {clip:'meteor_rush', name:'Meteor rush', seconds:1.8, contact:0.17, range:39},
  {clip:'wrecking_combo', name:'Wrecking combo', seconds:1.9, contact:0.29, range:12}
];
const comboBeats=[{phase:.29,damage:24},{phase:.53,damage:32},{phase:.78,damage:68}];

function leapPoint(from,surface,clearance,height,t){
  const point=from.map((v,i)=>v+(surface[i]+(i===2?clearance:0)-v)*t);
  point[2]+=4*height*t*(1-t);
  return point;
}

export function createHulkCombat(ops) {
  const toss=createOfficerThrow(ops);
  let action = null;
  let gait = null, nextGaitCheck = 0;
  let nextMove=null,nextThrow=0;
  function clear(){
    toss.cancel();
    const hero=action?.hero;
    const owned=hero && (!ops.owns || ops.owns(hero));
    if(owned && action.approaching)ops.stop(hero.ped,hulkDictionary,'kyle_run');
    if(owned && action.move.clip==='leap_smash'){
      const activeClip=action.leap?.punchStarted!=null?'landing_punch':'leap_smash';
      ops.stop?.(action.hero.ped,hulkDictionary,activeClip);
      action.hero.target=null; // The next combat decision resumes the native chase.
    }
    const jump=action?.leap;
    if(owned && jump?.held){
      const ped=action.hero.ped;
      if(jump.landed){
        const at=ops.position(ped);
        ops.moveTo(ped,[at[0],at[1],Math.max(at[2],jump.surface[2]+jump.clearance)]);
      }
      ops.hold(ped,false);
    }
    action=null;
  }
  function locomotion(now,alive) {
    if (!ops.speed || now<nextGaitCheck) return;
    nextGaitCheck=now+250;
    const hero=alive.find(f=>f.key==='jackedkyle');
    if (!hero || !ops.grounded(hero.ped)) return;
    const enemy=alive.find(f=>f.ped===hero.target);
    const speed=ops.speed(hero.ped);
    // Release the movement overlay for native close-range combat.
    const clip=enemy && gap(position(hero),position(enemy))<3.5 ? null
      : speed>2.6?'kyle_run':speed>0.55?'kyle_walk':'kyle_idle';
    if(gait && gait!==clip)ops.stop(hero.ped,hulkDictionary,gait);
    if(clip && (clip!==gait || ops.phase(hero.ped,hulkDictionary,clip)===null)) {
      ops.play(hero.ped,hulkDictionary,clip,-1);
    }
    gait=clip;
  }
  const position = fighter => ops.position(fighter.ped);
  const gap = (a,b) => Math.hypot(...a.map((v,i)=>v-b[i]));
  function start(hero, target, index, now, alive=[]) {
    if (action) return null;
    const a=position(hero), b=position(target), distance=gap(a,b);
    const ordered=hulkMoves.map((_,i)=>hulkMoves[((nextMove??index)+i)%hulkMoves.length]);
    if (!ops.grounded(hero.ped)) return null;
    let car=null,pair=null;
    const throwMove=hulkMoves.find(m=>m.clip==='officer_throw');
    const scheduled=ordered[0];
    if(scheduled!==throwMove && now>=nextThrow && alive.filter(f=>f.team==='Police').length>=2){
      ordered.splice(ordered.indexOf(throwMove),1);
      ordered.unshift(throwMove);
    }
    const move=ordered.find(m=>{
      if(m.clip==='officer_throw'){
        pair=now>=nextThrow && toss.findPair(hero,a,alive,m.range);
        return !!pair;
      }
      if(m.clip==='leap_smash')car=ops.patrolTarget(hero.ped,a,target.ped);
      return car!==null || distance<=m.range;
    });
    if (!move) return null;
    if(pair)target=pair.victim;
    const aim=pair?position(target):(car && ops.roofPoint(car))||b;
    ops.face(hero.ped,aim[0]-a[0],aim[1]-a[1]);
    const approaching=pair && gap(a,position(target))>2.85;
    if (!ops.play(hero.ped,hulkDictionary,approaching?'kyle_run':move.clip,approaching?-1:Math.round(move.seconds*1000))) return null;
    gait=null;
    nextMove=pair && scheduled!==throwMove?hulkMoves.indexOf(scheduled):(hulkMoves.indexOf(move)+1)%hulkMoves.length;
    if(pair)nextThrow=now+9000;
    action={move,hero,target:target.ped,car,started:now,lastTick:now,leap:null,hit:false,observed:false,
      beat:0,hitPeds:new Set()};
    if(pair){action.approaching=approaching;toss.begin(hero,target,pair.aim);}
    return car?'Patrol car smash':move.name;
  }
  function closeDistance(hero,enemy,at,metres) {
    const dest=position(enemy), dx=dest[0]-at[0],dy=dest[1]-at[1],len=Math.hypot(dx,dy);
    if(len<0.1)return at;
    ops.face(hero.ped,dx,dy);
    const step=Math.min(metres,Math.max(0,len-1.35));
    return step>0 ? ops.groundStep(hero.ped,at,[dx/len,dy/len],step) : at;
  }
  function rush(phase,hero,enemy,at,alive,dt) {
    if(phase<.17 || phase>.90 || !enemy)return;
    const end=closeDistance(hero,enemy,at,28*dt);
    for(const other of alive){
      if(other.team===hero.team || action.hitPeds.has(other.ped))continue;
      const p=position(other);
      if(gap(end,p)>2.8 || !ops.clearHit(hero.ped,end,p))continue;
      action.hitPeds.add(other.ped);
      ops.strike(at,other,68,7,5);
      ops.report?.({type:'hulk_impact',clip:'meteor_rush',target:other.name});
    }
  }
  function combo(phase,hero,enemy,at,dt) {
    if(!enemy)return;
    const near=phase<.80?closeDistance(hero,enemy,at,(phase<.29?23:8)*dt):at;
    // An interrupted or stalled clip must not discharge missed punches all at once.
    while(action.beat<comboBeats.length && phase>=comboBeats[action.beat].phase){
      const beat=comboBeats[action.beat++], p=position(enemy);
      if(phase-beat.phase>.15 || gap(near,p)>3.5 || !ops.clearHit(hero.ped,near,p))continue;
      const finish=action.beat===comboBeats.length;
      ops.strike(near,enemy,beat.damage,finish?7:0,finish?19:0);
      ops.report?.({type:'hulk_impact',clip:'wrecking_combo',beat:action.beat,target:enemy.name});
    }
  }
  function stompWave(now,alive) {
    const {hero,wave}=action;
    const radius=Math.min(23,1+(now-wave.started)*.030);
    ops.drawWave(wave.at,radius);
    for(const other of alive){
      if(other.team===hero.team || action.hitPeds.has(other.ped))continue;
      const p=position(other),d=Math.hypot(p[0]-wave.at[0],p[1]-wave.at[1]);
      if(d>radius || d<wave.previous-2.5 || Math.abs(p[2]-wave.at[2])>4)continue;
      action.hitPeds.add(other.ped);
      ops.strike(wave.at,other,Math.round(82-1.5*d),10,13);
      ops.report?.({type:'hulk_impact',clip:'seismic_stomp',target:other.name,metres:Math.round(d)});
    }
    wave.previous=radius;
    if(radius===23){action.wave=null;action.hit=true;}
  }
  function chooseLeapHeight(ped,from,surface,clearance){
    if(!ops.clearLeapStep)return leapHeight;
    for(const height of [leapHeight,20,12,7,4]){
      let previous=from;
      for(let i=1;i<=12;i++){
        const next=leapPoint(from,surface,clearance,height,i/12);
        if(!ops.clearLeapStep(ped,previous,next))break;
        if(i===12)return height;
        previous=next;
      }
    }
    return 0;
  }
  function advanceLeap(now,alive,at,dt) {
    const {hero,leap:jump}=action;
    const elapsed=now-jump.started;
    const t=Math.min(1,elapsed/flightMs);
    if(jump.car){
      const roof=ops.roofPoint(jump.car);
      if(roof && gap(roof,jump.from)<105 && gap(roof,jump.surface)<=Math.max(2,(now-(jump.roofChecked??jump.started))*.05))jump.surface=roof;
      else{
        jump.car=null;
        const [x,y,z]=jump.surface,ground=ops.ground(x,y,z);
        if(ground===null){clear();return;}
        jump.surface=[x,y,ground];
      }
    }
    jump.roofChecked=now;
    const surface=jump.surface;
    jump.peak=Math.max(jump.peak,at[2]-jump.from[2]);
    if(jump.punchStarted===null && elapsed>=flightMs-500){
      if(ops.play(hero.ped,hulkDictionary,'landing_punch',punchMs))jump.punchStarted=now;
    }
    // Sample playback during descent so its contact clock starts on the first visible frame.
    const phase=jump.punchStarted===null?null:ops.phase(hero.ped,hulkDictionary,'landing_punch');
    if(phase!==null)jump.sawPunch=true;
    else if(jump.punchStarted!==null && !jump.sawPunch && !jump.retried && now-jump.punchStarted>250){
      jump.retried=true;
      if(ops.play(hero.ped,hulkDictionary,'landing_punch',punchMs))jump.punchStarted=now;
    }
    const standingZ=surface[2]+jump.clearance;
    if(!jump.landed){
      const next=leapPoint(jump.from,surface,jump.clearance,jump.height,t);
      if(ops.clearLeapStep && !ops.clearLeapStep(hero.ped,at,next)){clear();return;}
      ops.moveTo(hero.ped,next);
      jump.landed=t===1;
      return;
    }
    if(phase===null || phase<0.24 || phase>0.90){
      const nextZ=at[2]+Math.min(Math.max(0,standingZ-at[2]),dt*5);
      if(nextZ!==at[2])ops.moveTo(hero.ped,[at[0],at[1],nextZ]);
      return;
    }
    const fist=ops.fist(hero.ped);
    if(!fist.every(Number.isFinite)){clear();return;}
    const contact=ops.punchSurface(hero.ped,jump.car,surface,fist);
    const target=contact||surface;
    const separation=fist[2]-target[2];
    const crossed=jump.prevSeparation>0 && separation<=0 && separation>=-0.35;
    jump.prevSeparation=contact?separation:null;
    if(jump.peak>jump.height*0.6 && contact && (Math.abs(separation)<=0.14 || crossed)){
      if(jump.car)ops.crush(jump.car);
      action.hit=true;
      impact(hero,contact,alive,12,125,22);
      ops.report?.({type:'landing_punch',point:contact,participants:[hero.ped,...(jump.car?[jump.car.id]:[])],target:jump.car?'patrol car':'ground',model:jump.car?.model,
        vehicle:jump.car?.id,rise:Math.round(jump.peak*10)/10,fistDistance:Math.round(Math.abs(separation)*100)/100});
    }else{
      // Bring the hand over a narrow roof gradually. Keep both boots above the
      // supporting surface while bending, and restore capsule clearance before release.
      const feet=ops.feetHeight?.(hero.ped) ?? Infinity;
      const safeZ=Math.min(standingZ,Math.max(surface[2]-.75,at[2]+target[2]+.09-feet));
      const goalZ=contact?Math.max(safeZ,Math.min(standingZ,at[2]-separation)):Math.max(safeZ,at[2]);
      const dz=Math.min(dt*8,Math.max(-dt*10,goalZ-at[2]));
      const dx=jump.car && !contact?surface[0]-fist[0]:0,dy=jump.car && !contact?surface[1]-fist[1]:0;
      const fraction=Math.min(1,dt*4/Math.max(.001,Math.hypot(dx,dy)));
      if(Math.abs(dz)+Math.hypot(dx,dy)*fraction>.002){
        ops.moveTo(hero.ped,[at[0]+dx*fraction,at[1]+dy*fraction,at[2]+dz]);
      }
    }
  }
  function tick(now,alive) {
    if (!action) {locomotion(now,alive);return;}
    const {hero,move,target}=action;
    const enemy=alive.find(f=>f.ped===target);
    if (!alive.includes(hero) || (!toss.inFlight() && (action.leap?now-action.leap.started>flightMs+punchMs+500:now-action.started>move.seconds*1000+700))) { clear(); return; }
    const at=position(hero), leap=move.clip==='leap_smash';
    const dt=Math.max(0,Math.min(.1,(now-action.lastTick)/1000));
    action.lastTick=now;
    if(action.approaching){
      if(!enemy || now-action.started>1800){clear();return;}
      const near=closeDistance(hero,enemy,at,27*dt);
      if(gap(near,position(enemy))<=2.85){
        if(!ops.play(hero.ped,hulkDictionary,move.clip,2400)){clear();return;}
        action.started=now;action.approaching=false;
      }
      return;
    }
    if(action.wave){stompWave(now,alive);return;}
    if(action.leap){
      if(!action.hit)advanceLeap(now,alive,at,dt);
      else{
        const stand=action.leap.surface[2]+action.leap.clearance;
        if(at[2]<stand-.01)ops.moveTo(hero.ped,[at[0],at[1],Math.min(stand,at[2]+5*dt)]);
        else if(now-action.leap.punchStarted>=punchMs)clear();
      }
      return;
    }
    const phase=ops.phase(hero.ped,hulkDictionary,move.clip);
    if(phase!==null && phase>0 && !action.observed){
      action.observed=true;
      ops.report?.({type:'hulk_animation',clip:move.clip,phase,ped:hero.ped});
    }
    if(toss.active()){
      if(toss.tick(now,phase,alive,other=>closeDistance(hero,other,at,25*dt)))clear();
      return;
    }
    if(move.clip==='meteor_rush' || move.clip==='wrecking_combo'){
      if(phase!==null){
        if(move.clip==='meteor_rush')rush(phase,hero,enemy,at,alive,dt);
        else combo(phase,hero,enemy,at,dt);
      }
      if((phase===null && action.observed) || phase>=.97)clear();
      return;
    }
    if (phase!==null && phase>=move.contact && !action.hit) {
      if (leap) {
        const car=action.car;
        let surface=car && ops.roofPoint(car);
        const lockedCar=surface?car:null;
        const floor=ops.ground(...at);
        const clearance=floor===null?1:Math.min(1.35,Math.max(0.65,at[2]-floor));
        if(!surface && enemy){
          const landing=ops.landingPoint(hero.ped,at,position(enemy));
          if(landing)surface=[landing[0],landing[1],landing[2]-clearance];
        }
        if(!surface){clear();return;}
        const height=chooseLeapHeight(hero.ped,at,surface,clearance);
        if(!height){clear();return;}
        action.leap={from:at,car:lockedCar,surface,clearance,height,started:now,punchStarted:null,peak:0,held:true,landed:false};
        ops.hold(hero.ped,true);
        ops.report?.({type:'leap_target',target:lockedCar?'patrol car':'ground',vehicle:lockedCar?.id,model:lockedCar?.model});
        advanceLeap(now,alive,at,dt);
        return;
      } else if(move.clip==='seismic_stomp'){
        const z=ops.ground(...at);
        if(z===null || !ops.grounded(hero.ped)){clear();return;}
        action.wave={at:[at[0],at[1],z+.12],started:now,previous:0};
        ops.shockwave(action.wave.at,12);
        stompWave(now,alive);
        return;
      } else {
        action.hit=true;
        if (move.clip==='heavy_hook') {
          if (enemy && gap(at,position(enemy))<=move.range) {
            ops.strike(at,enemy,110,18);ops.report?.({type:'hulk_impact',clip:move.clip,target:enemy.name});
          }
        } else impact(hero,at,alive,move.range,84,16);
      }
    }
    if (action.hit && (phase===null || phase>=0.97)) action=null;
  }
  function impact(hero,at,alive,radius,power,force) {
    ops.shockwave(at,radius);
    ops.report?.({type:'hulk_impact',clip:action.move.clip,radius,
      ...(action.leap?{rise:Math.round(action.leap.peak*10)/10}:{})});
    for (const other of alive) {
      if (other.team===hero.team) continue;
      const distance=gap(at,position(other));
      if (distance<=radius) {
        const factor=1-0.60*distance/radius;
        ops.strike(at,other,Math.round(power*factor),force*factor);
      }
    }
  }
  return {start,tick,clear,busy:()=>action!==null,jumpView:()=>action?.leap,throwAim:toss.aim,throwActive:toss.active};
}
