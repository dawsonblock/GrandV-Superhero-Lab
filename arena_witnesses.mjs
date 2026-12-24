// Each instance owns the witnesses and pending model choice for exactly one round.
export function createArenaWitnesses(ops, emit) {
  const people = [];
  let pending = null, cursor = 0, nextThink = 0, nextRoster = 0, sequence = 0;
  let serial = 0;
  const facts = {
    fight: ['I saw someone fighting in the street.', null],
    gunfire: ['I saw someone fire a gun.', 'I heard gunfire nearby.'],
    blast: ['I saw a blast in the street.', 'I heard a loud bang.'],
    grab: ['I saw a big shirtless man grab an officer.', null],
    release: ['I saw a big shirtless man throw an officer.', null],
    impact: ['I saw one officer collide with another.', 'I heard a heavy thud.'],
    landing: ['I saw a big shirtless man punch the ground as he landed.', 'I heard a heavy crash.'],
    roof: ['I saw a big shirtless man land a punch on a patrol car.', 'I heard a heavy crash.']
  };
  function add(entity, role, label) {
    people.push({entity, role, label, id:people.length+1, memory:[], acted:0, available:true, action:'', until:0});
  }
  function remember(w, fact) {
    w.memory.push(fact);
    if(w.memory.length>16){
      const discard=w.memory.findIndex((fact,i)=>!['radio','face'].includes(fact.kind) ||
        w.memory.slice(i+1).some(later=>later.kind===fact.kind));
      w.memory.splice(discard,1);
    }
  }
  function observe(kind, point, participants=[]) {
    if(!facts[kind] || !point?.every(Number.isFinite))return;
    const time=ops.now(), id=++sequence, loud=!!facts[kind][1];
    for(const w of people){
      if(!w.available || participants.includes(w.entity.id))continue;
      const eye=ops.eye(w.entity.id), delta=point.map((v,i)=>v-eye[i]);
      const distance=Math.hypot(delta[0],delta[1],delta[2]);
      if(distance>(loud?58:36))continue;
      if(!ops.living(w.entity))continue;
      const ahead=ops.forward(w.entity.id);
      const facing=delta[0]*ahead[0]+delta[1]*ahead[1]>=.25*Math.hypot(delta[0],delta[1]);
      const sight=distance<=36 && facing;
      if(!sight && !loud)continue;
      const clear=(sight || distance>28) && ops.visible(eye,point,w.entity.id,participants);
      const seen=sight && clear;
      if(!seen && (!loud || distance>(clear?58:28)))continue;
      const sense=seen?'saw':'heard';
      const text=facts[kind][seen?0:1];
      const last=w.memory.at(-1);
      if(last?.text===text && time-last.time<1100)continue;
      const urgent=loud && distance<=9;
      remember(w,{id,kind:seen?kind:'noise',sense,text,time,point:point.slice(),distance:Math.round(distance),urgent});
    }
  }
  function options(w){
    return w.role==='Officer'?['watch','warn','stay on task']:['flee','watch','warn'];
  }
  function react(w,incident,pick,source,now){
    if(!ops.living(w.entity) || !ops.ready(w.entity.id) || now-incident.time>12000)return;
    ops.routines?.suspend(w,true);
    if(!ops.act(w.entity,pick,incident.point))return;
    w.acted=incident.id;w.until=now+(pick==='flee'?7500:3500);w.action=pick;
    if(pick==='warn'){
      const origin=ops.eye(w.entity.id), alert=++sequence;
      const direct=ops.exchanges?.start(w,people.filter(p=>p.role==='Civilian'),now,'warning',
        (other,time)=>storeReport(other,w,incident,'face',time));
      for(const other of people){
        if(other===w || other===direct || !other.available || !ops.living(other.entity))continue;
        const p=ops.eye(other.entity.id);
        if(Math.hypot(...p.map((v,i)=>v-origin[i]))>16)continue;
        remember(other,{id:alert,kind:'warning',sense:'told',text:w.label+' warned me there was danger nearby.',time:now,point:incident.point.slice(),distance:Math.round(Math.hypot(...p.map((v,i)=>v-incident.point[i])))});
      }
    }
    emit({type:'npc_reaction',id:w.id,name:w.label,action:pick,source});
    nextRoster=0;
  }
  function act(pick, source, now){
    const req=pending;
    pending=null;
    if(req && req.options.includes(pick) && now>=req.w.until && req.incident.id>req.w.acted){
      react(req.w,req.incident,pick,source,now);
    }
  }
  function fallback(req){
    return req.w.role==='Officer'?'stay on task':req.incident.distance<15?'flee':'watch';
  }
  function storeReport(w,reporter,fact,channel,time){
    const at=ops.eye(w.entity.id);
    const text=reporter.label+(channel==='face'?' warned me face to face.':' radioed me about trouble nearby.');
    remember(w,{id:++sequence,kind:channel,sense:'told',text,
      point:fact.point.slice(),time,distance:Math.round(Math.hypot(...at.map((v,i)=>v-fact.point[i])))});
    nextRoster=0;
  }
  function tick(now, fighting, reply){
    ops.exchanges?.tick(now,fighting);
    ops.squad?.tick(people,now,fighting,(w,reporter,fact,channel='radio',time=now)=>storeReport(w,reporter,fact,channel,time));
    if(fighting){
      for(const w of people){
        if(!w.available || w.role!=='Civilian' || w.action==='flee')continue;
        const danger=w.memory.findLast(f=>f.urgent && f.id>w.acted && now-f.time<1200);
        if(danger)react(w,danger,'flee','reflex',now);
      }
    }
    if(pending?.w && (now<pending.w.until || pending.incident.id<=pending.w.acted))pending=null;
    if(fighting && pending?.plan && people.some(w=>{
      const recent=w.memory.at(-1);
      return w.available && !w.action && recent && recent.id>w.acted && now-recent.time<12000;
    }))pending=null;
    if(pending?.plan){
      if(reply?.ticket===pending.ticket || now>=pending.deadline){
        if(reply?.ticket===pending.ticket && now<pending.deadline)pending.plan.accept(pending.options[reply.index]);
        pending=null;
      }
    }else if(pending && !fighting)pending=null;
    if(pending && !pending.plan && reply?.ticket===pending.ticket && now<pending.deadline){
      const pick=pending.options[reply.index];
      act(pick ?? fallback(pending),pick?'model':'reflex',now);
    }else if(pending && now>=pending.deadline)act(fallback(pending),'reflex',now);
    if(now>=nextRoster){
      nextRoster=now+800;
      for(const w of people){
        w.available=w.available && ops.living(w.entity);
        if(w.available && w.action && now>=w.until){
          if(w.role==='Civilian' && w.action==='flee' && ops.ready(w.entity.id))ops.resume(w.entity);
          w.action='';
        }
      }
      ops.routines?.tick(people,now);
      emit({type:'npc_roster',people:people.filter(w=>w.available).map(w=>({
        id:w.id,label:w.label,role:w.role,occupation:w.entity.occupation,action:w.action,routine:w.routine||'',friend:w.friend||null,
        facts:w.memory.map(({id,kind,sense,text})=>({id,kind,sense,text}))
      }))});
    }
    if(pending || now<nextThink || !people.length)return;
    nextThink=now+350;
    for(let i=0;fighting && i<people.length;i++){
      const w=people[cursor++%people.length];
      const incident=w.memory.at(-1);
      if(!w.available || !incident || incident.id<=w.acted || now-incident.time>12000 ||
         now<w.until || !ops.living(w.entity) || !ops.ready(w.entity.id))continue;
      const allowed=options(w).filter(pick=>pick!=='warn' || incident.sense!=='told');
      pending={w,incident,options:allowed,ticket:++serial,deadline:now+4800};
      emit({type:'npc_choice',ticket:serial,role:w.role,observation:incident.text,
        distance:incident.distance,options:allowed});
      return;
    }
    const plan=ops.routines?.nextChoice();
    if(plan){
      pending={plan,options:plan.options,ticket:++serial,deadline:now+4800};
      emit({type:'npc_choice',mode:'routine',ticket:serial,role:'Civilian',options:plan.options,finished:plan.finished,hour:plan.hour});
    }
  }
  return {add,observe,tick,byId:id=>people[id-1]};
}
