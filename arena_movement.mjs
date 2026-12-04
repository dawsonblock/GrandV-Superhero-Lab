// Positive forward closes on the opponent. Positive side moves to the hero's left.
const rollDict = 'move_strafe@roll';
const jumpDict = 'move_jump';
const runDict = 'move_f@multiplayer';
const dodgeDict = 'melee@unarmed@streamed_core';

const maneuvers = {
  roll:    {name:'Combat roll',       forward:0.1,  side:1,   speed:8,  ms:750,  rest:1050, dict:rollDict},
  escape:  {name:'Evasive backstep',  forward:-0.8, side:0.6, speed:9,  ms:560,  rest:950,  dict:dodgeDict},
  grapple: {name:'Grapnel glide',     forward:1,    side:0.2, speed:15, ms:1100, rest:950,  lift:6, dict:jumpDict},
  sprint:  {name:'Arcing pursuit',    forward:1,    side:0.7, speed:18, ms:850,  rest:600, dict:runDict},
  bound:   {name:'Amazon bound',      forward:1,    side:0.2, speed:17, ms:950,  rest:750,  lift:7, dict:jumpDict},
  pivot:   {name:'Sidestep counter',  forward:0.12, side:1,   speed:10, ms:600,  rest:700,  dict:dodgeDict}
};

export function chooseGroundMove(key, gap, elevation, pressured, previous) {
  if (key==='batman') {
    if (gap>11 || (elevation>3 && gap>4)) return 'grapple';
    return (pressured || gap<4) && previous!=='escape' ? 'escape' : 'roll';
  }
  if (gap<4.5 || (pressured && previous!=='pivot' && gap<10)) return 'pivot';
  return (elevation>2 || gap>9) && previous!=='bound' ? 'bound' : 'sprint';
}

export function groundDirection(from, enemy, plan, side, progress) {
  const dx=enemy[0]-from[0], dy=enemy[1]-from[1], length=Math.hypot(dx,dy);
  const x=length>0.1?dx/length:0, y=length>0.1?dy/length:1;
  const lateral=plan.side*side*(plan===maneuvers.sprint?1-1.8*progress:1);
  const scale=Math.hypot(plan.forward,lateral);
  return [(x*plan.forward-y*lateral)/scale,(y*plan.forward+x*lateral)/scale];
}

// Estimate where a moving opponent will be in the next fraction of a second.
// The cap keeps streamed pedestrians and collision impulses from producing distant goals.
export function leadPoint(point, velocity, seconds) {
  const speed=Math.hypot(velocity[0],velocity[1]);
  const horizon=Number.isFinite(speed)?Math.min(seconds,5/Math.max(speed,0.01)):0;
  return point.map((n,i)=>i<2 && Number.isFinite(velocity[i]) ? n+velocity[i]*horizon : n);
}

export function createGroundMovement(api, ops, report) {
  const tracks=new Map();
  function clearRoute(p,dir,ped,groundReference=p[2]) {
    const eye=[p[0],p[1],p[2]+0.32];
    const goal=[eye[0]+dir[0]*3,eye[1]+dir[1]*3,eye[2]];
    const hit=api.clipSegment(eye,goal,ped,19);
    const z=ops.ground(goal[0],goal[1],groundReference);
    return Math.hypot(hit[0]-eye[0],hit[1]-eye[1])>=2.55 &&
      z!==null && Math.abs(z-groundReference)<2.9;
  }
  function finish(track,ped) {
    if(track.move?.clip) api.stopPose(ped,track.move.dict,track.move.clip);
    track.move=null;
  }
  function tick(now,hero,target) {
    let track=tracks.get(hero.ped);
    if(!track){
      track={next:now,side:hero.key==='batman'?1:-1,last:null,hp:api.health(hero.ped),move:null};
      tracks.set(hero.ped,track);
    }
    const ped=hero.ped;
    if(!target || api.dead(ped) || api.dead(target.ped) || ops.down(ped)){
      finish(track,ped);return;
    }
    if(track.move && (track.move.enemy!==target.ped || now>=track.move.end))finish(track,ped);
    if(!track.move && now<track.next)return;
    const p=ops.position(ped), b=ops.position(target.ped);
    const gap=Math.hypot(b[0]-p[0],b[1]-p[1]);
    if(!Number.isFinite(gap) || gap>95){finish(track,ped);track.next=now+300;return;}
    if(!track.move){
      if(ops.airborne(ped)){track.next=now+200;return;}
      const hp=api.health(ped);
      const kind=chooseGroundMove(hero.key,gap,b[2]-p[2],hp<track.hp || ops.shooting(target.ped),track.last);
      track.hp=hp;
      const plan=maneuvers[kind];
      const side=[-track.side,track.side].find(s=>clearRoute(p,groundDirection(p,b,plan,s,0),ped));
      if(!side){track.next=now+300;return;}
      track.side=side;track.last=kind;track.next=now+plan.ms+plan.rest;
      const clip=plan.dict===rollDict?'combatroll_fwd_p1_00':
        plan.dict===dodgeDict?'dodge_generic_'+(side>0?'l':'r'):
        plan.dict===jumpDict?'jump_launch_long_high_'+(side>0?'l':'r'):'run';
      track.move={plan,dict:plan.dict,clip,enemy:target.ped,start:now,end:now+plan.ms,
        origin:p,nextProbe:now+160,observed:false,poseSeen:false,played:false,nextPoseCheck:now+100};
      const facing=plan.dict===rollDict?groundDirection(p,b,plan,side,0):[b[0]-p[0],b[1]-p[1]];
      ops.face(ped,facing);
      if(clip)track.move.played=api.playPose(ped,plan.dict,clip,plan.ms);
    }
    const m=track.move, t=Math.min(1,(now-m.start)/m.plan.ms);
    const dir=groundDirection(p,b,m.plan,track.side,t);
    if(now>=m.nextProbe){
      m.nextProbe=now+170;
      if(!clearRoute(p,dir,ped,m.plan.lift?m.origin[2]:p[2])){finish(track,ped);return;}
    }
    const rising=now===m.start && m.plan.lift;
    ops.velocity(ped,dir[0]*m.plan.speed,dir[1]*m.plan.speed,rising || ops.velocityOf(ped)[2]);
    if(m.plan===maneuvers.roll && t>=0.48 && m.clip==='combatroll_fwd_p1_00' && m.played){
      m.clip='combatroll_fwd_p2_00';m.played=api.playPose(ped,m.dict,m.clip,Math.max(100,Math.ceil(m.end-now)));
    }
    if(m.played && !m.poseSeen && now>=m.nextPoseCheck){
      m.poseSeen=api.isPlayingPose(ped,m.dict,m.clip);m.nextPoseCheck=now+120;
    }
    const travel=Math.hypot(p[0]-m.origin[0],p[1]-m.origin[1]);
    if(!m.observed && travel>=1.15 && (!m.played || m.poseSeen || t>=0.55)){
      m.observed=true;
      report(hero,m.plan.name,target,travel,p[2]-m.origin[2],m.poseSeen);
    }
    if(m.plan===maneuvers.grapple)ops.cable(p,target.ped);
  }
  return {tick, suspend(hero,now,ms){
    const track=tracks.get(hero.ped);
    if(track){finish(track,hero.ped);track.next=Math.max(track.next,now+ms);}
  }};
}
