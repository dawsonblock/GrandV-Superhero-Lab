// A short conversation owns two staged peds until they finish or need to react.
export function createFaceExchange(ops,emit) {
  let pair=null;
  const gap=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  const able=w=>w.available && ops.living(w.entity) && ops.ready(w.entity.id);
  const free=w=>able(w) && !['flee','reposition','alert squad'].includes(w.action);
  function mark(w,action){w.action=action;w.until=Infinity;}
  function turn(){
    const {a,b}=pair;
    ops.turn(a.entity.id,b.entity.id);
    ops.turn(b.entity.id,a.entity.id);
    pair.turning=true;
  }
  function start(a,neighbors,now,kind,delivered,finished){
    if(pair || !free(a))return null;
    const from=ops.position(a.entity.id);
    const candidates=neighbors.filter(w=>w!==a && free(w)).map(b=>{
      const p=ops.position(b.entity.id);
      return {b,p,d:gap(from,p)};
    }).filter(o=>o.d>=.65 && o.d<=6 && Math.abs(from[2]-o.p[2])<1).sort((x,y)=>x.d-y.d);
    for(const {b,p,d} of candidates){
      if(!ops.visible(a.entity.id,b.entity.id))continue;
      if(d>3 && !ops.canWalk(a.entity.id,from,p))continue;
      ops.prepare(a);ops.prepare(b);
      pair={a,b,kind,delivered,finished,start:now,spoken:false,turning:false};
      mark(a,'meeting witness');mark(b,'meeting witness');
      if(d<=3)turn();
      else{
        ops.wait(b.entity.id);
        const point=p.map((v,i)=>v+(from[i]-v)*1.8/d);
        ops.walk(a.entity.id,point);
      }
      return b;
    }
    return null;
  }
  function end(now,active){
    const ended=pair;
    if(!ended)return;
    pair=null;
    for(const w of [ended.a,ended.b]){
      if(!['meeting witness','speaking','listening'].includes(w.action))continue;
      w.action='';w.until=now;
      if(able(w))ops.release(w);
    }
    ended.finished?.(now,active,ended.spoken?ended.b:null);
  }
  function tick(now,active){
    if(!pair)return;
    const {a,b}=pair;
    if(!active || !able(a) || !able(b) || [a,b].some(w=>!['meeting witness','speaking','listening'].includes(w.action))){
      end(now,active);return;
    }
    const one=a.entity.id,two=b.entity.id,d=gap(ops.position(one),ops.position(two));
    if(d>7 || !ops.visible(one,two) || now-pair.start>5000){end(now,active);return;}
    if(pair.spoken){if(now>=pair.until || d>3.5)end(now,active);return;}
    if(d>3)return;
    if(!pair.turning){turn();return;}
    if(!ops.facing(one,two) || !ops.facing(two,one))return;
    pair.spoken=true;pair.until=now+1350;
    mark(a,'speaking');mark(b,'listening');
    ops.look(one,two);ops.look(two,one);
    pair.delivered(b,now);
    emit({type:'face_exchange',speaker:a.label,listener:b.label,kind:pair.kind,metres:+d.toFixed(1)});
  }
  return {start,tick,owns:ped=>!!pair && (pair.a.entity.id===ped || pair.b.entity.id===ped)};
}
