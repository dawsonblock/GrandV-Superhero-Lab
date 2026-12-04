// All state belongs to the current street session. Paired neighbors share a
// schedule so each meeting has a specific counterpart who can actually attend.
export function createCivilianRoutines(ops, emit) {
  const visits=['work','shop','meet'];
  const groups=new Map();
  let offers=[];
  const distance=(a,b)=>Math.hypot(...a.map((n,i)=>n-b[i]));
  function setStatus(w,status,partner=null){
    if(w.routine===status && w.friend===partner)return;
    w.routine=status;w.friend=partner;
    if(status)emit({type:'civilian_activity',id:w.id,activity:status,friend:partner});
  }
  function release(w,canClear) {
    if(w.visit?.owns && canClear)ops.clear(w.entity.id);
    w.visit=null;
    setStatus(w,'');
  }
  function suspend(w,canClear){
    if(w.role==='Civilian')release(w,canClear);
  }
  function startWalk(w,kind,goal,partner,now){
    const at=ops.position(w.entity.id);
    ops.walk(w.entity.id,goal.point);
    w.visit={kind,goal,stage:'travel',owns:true,best:distance(at,goal.point),progressAt:now,tries:0,at:now};
    setStatus(w,kind+'_travel',partner);
  }
  function waiting(w,now,canClear){
    release(w,canClear);
    w.retryAt=now+3500;
  }
  function advance(w,kind,other,now){
    const ped=w.entity.id,partner=kind==='meet'?other.label:null;
    if(w.visit?.kind!==kind){
      release(w,!!w.visit);
      if(now<(w.retryAt||0))return;
      const goal=ops.destination(kind,w.id);
      if(!goal){w.retryAt=now+3500;return;}
      startWalk(w,kind,goal,partner,now);
    }
    const v=w.visit, at=ops.position(ped), gap=distance(at,v.goal.point);
    if(!ops.usable(v.goal)){waiting(w,now,true);return;}
    if(v.stage==='travel'){
      if(gap>1.45){
        if(gap<v.best-.35){v.best=gap;v.progressAt=now;}
        if(now-v.progressAt>5200){
          if(v.tries>=1){waiting(w,now,true);return;}
          const alternate=ops.destination(kind,w.id,true);
          if(!alternate){waiting(w,now,true);return;}
          v.goal=alternate;v.best=distance(at,alternate.point);v.progressAt=now;v.tries++;
          ops.walk(ped,alternate.point);
        }
        return;
      }
      ops.clear(ped);
      v.stage='arrived';v.at=now;
      setStatus(w,kind+'_arrived',partner);
    }
    if(gap>2.8){waiting(w,now,true);return;}
    if(kind==='meet'){
      const near=other.visit?.kind==='meet' && other.visit.stage!=='travel' && !other.action &&
        distance(at,ops.position(other.entity.id))<=3.2;
      if(!near){
        if(v.stage==='active'||v.stage==='starting')ops.clear(ped);
        v.stage='arrived';setStatus(w,'meet_arrived',partner);return;
      }
      if(v.stage==='arrived'){
        ops.chat(ped,other.entity.id);
        v.stage='starting';v.at=now;
      }
      if(ops.facing(ped,other.entity.id)){v.stage='active';setStatus(w,'meet_active',partner);}
      else if(now-v.at>3600){v.stage='arrived';setStatus(w,'meet_arrived',partner);}
      return;
    }
    if(v.stage==='arrived'){
      ops.perform(ped,kind,v.goal.face);
      v.stage='starting';v.at=now;
    }
    if(ops.performing(ped,kind)){
      v.stage='active';setStatus(w,kind+'_active');return;
    }
    if(v.stage==='active'||now-v.at>4500)waiting(w,now,true);
  }
  function tick(people,now){
    offers=[];
    const civilians=people.filter(w=>w.role==='Civilian');
    const hourBlock=Math.floor(ops.hour()/4);
    const canAct=new Set();
    for(const w of civilians){
      const able=w.available && ops.ready(w.entity.id);
      const quiet=now-(w.memory.at(-1)?.time??-Infinity)>5000;
      if(able && quiet && !w.action)canAct.add(w);
      else release(w,able && !w.action);
    }
    for(let i=0;i<civilians.length;i+=2){
      const pair=civilians.slice(i,i+2);
      let group=groups.get(i);
      if(!group){group={index:(i/2+hourBlock)%visits.length,block:hourBlock,finishAt:null};groups.set(i,group);}
      if(group.block!==hourBlock || (group.finishAt!==null && now>=group.finishAt)){
        const planned=group.block===hourBlock && group.next;
        group.index=planned?visits.indexOf(planned):(group.index+1)%visits.length;
        if(planned)emit({type:'civilian_plan',residents:pair.map(w=>w.id),activity:planned,source:'model'});
        group.block=hourBlock;group.finishAt=null;group.next=null;group.requested=false;
      }
      let kind=visits[group.index];
      const availableVisits=visits.filter(visit=>(ops.supports?.(visit)??true) && (visit!=='meet' || pair.filter(w=>w.available).length===2));
      if(!availableVisits.includes(kind))kind=availableVisits.includes('shop')?'shop':availableVisits[0];
      if(!kind)continue;
      for(const [j,w] of pair.entries()){
        if(canAct.has(w))advance(w,kind,pair[1-j],now);
      }
      const living=pair.filter(w=>w.available);
      if(living.length && living.every(w=>w.visit?.stage==='active')){
        group.finishAt??=now+(kind==='work'?24000:kind==='shop'?16000:18000);
        if(!group.requested && group.finishAt-now<=8000){
          const options=availableVisits.filter(visit=>visit!==kind);
          if(options.length>1)offers.push({group,options,kind,hour:hourBlock*4,finishAt:group.finishAt});
        }
      }else{group.finishAt=null;group.next=null;group.requested=false;}
    }
  }
  function nextChoice(){
    const offer=offers.find(o=>!o.group.requested);
    if(!offer)return null;
    offer.group.requested=true;
    return {options:offer.options,finished:offer.kind,hour:offer.hour,
      accept:choice=>{
        if(offer.group.finishAt===offer.finishAt && offer.options.includes(choice))offer.group.next=choice;
      }};
  }
  return {tick,suspend,nextChoice};
}
