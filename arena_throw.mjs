// Follow the two moving torsos between simulation frames so a fast body cannot skip a contact.
function closestPass(a,b,c,d) {
  const offset=a.map((v,i)=>v-c[i]);
  const step=b.map((v,i)=>v-d[i]-offset[i]);
  const len2=step.reduce((n,v)=>n+v*v,0);
  const t=len2?Math.max(0,Math.min(1,-offset.reduce((n,v,i)=>n+v*step[i],0)/len2)):0;
  const body=a.map((v,i)=>v+(b[i]-v)*t), other=c.map((v,i)=>v+(d[i]-v)*t);
  return {t,body,other,gap:Math.hypot(...body.map((v,i)=>v-other[i]))};
}

export function createOfficerThrow(ops) {
  let grip=null;
  const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  const officer=f=>f?.team==='Police' && ops.available(f);
  function receiver(victim,from,alive) {
    let best=null,nearest=28;
    for(const f of alive){
      if(f.ped===victim.ped || !officer(f))continue;
      const p=ops.torso(f.ped),d=distance(from,p);
      if(d>=2.5 && d<nearest && ops.clearHit(victim.ped,from,p)){best=f;nearest=d;}
    }
    return best;
  }
  function plan(victim,alive){
    return officer(victim) ? receiver(victim,ops.torso(victim.ped),alive) : null;
  }
  function findPair(hero,at,alive,range){
    const reachable=alive.filter(officer).map(f=>({f,d:distance(at,ops.position(f.ped))}))
      .filter(({d})=>d<=range).sort((a,b)=>a.d-b.d);
    for(const {f} of reachable){
      if(!ops.clearHit(hero.ped,at,ops.torso(f.ped)))continue;
      const aim=plan(f,alive);
      if(aim)return {victim:f,aim};
    }
    return null;
  }
  function cancel(){
    if(grip?.held){
      ops.drop(grip.hero,grip.victim);
    }
    if(grip?.held || grip?.flight)grip.victim.target=null;
    grip=null;
  }
  function begin(hero,victim,aim){grip={hero,victim,aim,held:false,flight:null};}
  function track(now,alive){
    const {victim,flight}=grip, point=ops.torso(victim.ped);
    if(now-flight.started>1550 || distance(point,flight.previous)>10)return true;
    const travel=distance(point,flight.from);
    let first=null;
    for(const f of alive){
      if(f.ped===victim.ped || !officer(f))continue;
      const p=ops.torso(f.ped),prev=flight.others.get(f.ped);
      flight.others.set(f.ped,p);
      if(!prev || travel<1.2)continue;
      const pass=closestPass(flight.previous,point,prev,p);
      const touching=ops.touching(victim.ped,f.ped);
      if(!touching && (pass.gap>0.95 || !ops.clearHit(victim.ped,pass.body,pass.other)))continue;
      if(!first || pass.t<first.pass.t)first={f,pass,touching};
    }
    if(first){
      ops.strike(flight.from,first.f,95,12,6);
      ops.strike(flight.from,victim,55,4,2);
      ops.report?.({type:'officer_throw',stage:'impact',point:first.pass.other,participants:[victim.ped,first.f.ped],from:victim.name,to:first.f.name,aimedAt:grip.aim.name,
        metres:Math.round(travel*10)/10,contact:first.touching?'physics':'swept',separation:Math.round(first.pass.gap*100)/100});
      return true;
    }
    flight.previous=point;
    return false;
  }
  function tick(now,phase,alive,approach){
    const {hero,victim}=grip;
    if(!alive.includes(victim) || !ops.available(victim))return true;
    if(grip.flight)return track(now,alive);
    if(phase===null)return grip.held;
    if(!grip.held){
      if(phase>.49)return true;
      const near=approach(victim),p=ops.torso(victim.ped);
      if(phase<.24 || distance(near,p)>2.85 || !ops.clearHit(hero.ped,near,p))return false;
      if(!ops.grab(hero,victim))return true;
      grip.held=true;
      ops.report?.({type:'officer_throw',stage:'grab',point:p,participants:[hero.ped,victim.ped],from:hero.name,to:victim.name});
    }
    if(!ops.attached(hero,victim))return true;
    const from=ops.torso(victim.ped);
    if(!alive.includes(grip.aim) || !officer(grip.aim) || !ops.clearHit(victim.ped,from,ops.torso(grip.aim.ped))){
      grip.aim=receiver(victim,from,alive);
      if(!grip.aim)return true;
    }
    const dest=ops.torso(grip.aim.ped),a=ops.position(hero.ped);
    ops.face(hero.ped,dest[0]-a[0],dest[1]-a[1]);
    if(phase<.73)return false;
    const delta=dest.map((v,i)=>v-from[i]),range=Math.hypot(delta[0],delta[1]);
    if(range<1 || range>31)return true;
    const seconds=Math.min(.92,Math.max(.28,range/24));
    const vel=ops.velocityOf(grip.aim.ped);
    const impulse=delta.map((v,i)=>v/seconds+Math.max(-4,Math.min(4,vel[i])));
    impulse[2]+=4.9*seconds;
    ops.drop(hero,victim);
    grip.held=false;
    if(ops.attached(hero,victim))return true;
    ops.launch(victim,impulse);
    grip.flight={started:now,from,previous:from,others:new Map(alive.filter(f=>f!==victim && officer(f)).map(f=>[f.ped,ops.torso(f.ped)]))};
    ops.report?.({type:'officer_throw',stage:'release',point:from,participants:[hero.ped,victim.ped],from:victim.name,to:grip.aim.name,metres:Math.round(range*10)/10});
    return false;
  }
  return {findPair,begin,tick,cancel,active:()=>!!grip,inFlight:()=>!!grip?.flight,aim:()=>grip?.aim};
}
