export const sixStarThreshold=6;
export const sixStarReserveSize=4;

export function createOfficerCase(api,emit){
  const watched=new Map(),counted=new Set();
  let nextScan=0,ambient=[],nextOrder=0,lastCount=-1,lastContact=null;
  function track(ped,hash,staged=true){
    if(counted.has(ped))return;
    const known=watched.get(ped);
    if(known?.actualModel===hash){
      if(staged)known.staged=true;
      return;
    }
    watched.set(ped,{ped,actualModel:hash,staged,key:'patrol'+ped,name:'City patrol '+ped,
      team:'Police',city:true,order:'',goal:null});
  }
  function update(now,player,active=true){
    if(now>=nextScan){
      nextScan=now+400;
      const present=new Set(api.cityOfficers());
      for(const ped of present){
        if(ped!==player && !watched.has(ped) && !counted.has(ped) && !api.confirmedDead(ped))track(ped,api.modelOf(ped),false);
      }
      for(const w of watched.values()){
        if(!w.staged && !present.has(w.ped)){
          // A ped can stream out between samples. Only a confirmed death counts.
          if(!api.exists(w.ped) || api.modelOf(w.ped)!==w.actualModel || !api.confirmedDead(w.ped))watched.delete(w.ped);
        }
      }
    }
    ambient=[];
    for(const [ped,w] of watched){
      if(!api.exists(ped) || api.modelOf(ped)!==w.actualModel){watched.delete(ped);continue;}
      if(!api.confirmedDead(ped)){
        if(!w.staged && !api.dead(ped))ambient.push(w);
        continue;
      }
      watched.delete(ped);
      if(!active)continue;
      counted.add(ped);
      emit({type:'officer_losses',deaths:counted.size,threshold:sixStarThreshold});
      if(counted.size===sixStarThreshold)emit({type:'six_star',stars:6,deaths:counted.size});
    }
    return counted.size>=sixStarThreshold;
  }
  function direct(now,player,point,contact){
    if(counted.size<sixStarThreshold)return;
    if(now<nextOrder && contact===lastContact)return;
    nextOrder=now+550;lastContact=contact;
    for(const w of ambient){
      const transport=api.cityTransport(w.ped),order=transport+(contact?' pursue':' search');
      if(w.order===order && (contact || Math.hypot(...point.map((v,i)=>v-w.goal[i]))<10))continue;
      api.orderCityOfficer(w.ped,player,point,contact,transport);
      w.order=order;w.goal=point.slice();
    }
    if(lastCount!==ambient.length){
      lastCount=ambient.length;
      emit({type:'city_dispatch',responding:lastCount});
    }
  }
  function standDown(){
    for(const w of watched.values()){
      if(w.order && api.exists(w.ped) && api.modelOf(w.ped)===w.actualModel && !api.dead(w.ped)){
        api.standDownCityOfficer(w.ped);w.order='';
      }
    }
  }
  return {track,update,direct,standDown,get cityUnits(){return ambient;},get deaths(){return counted.size;},
    get escalated(){return counted.size>=sixStarThreshold;}};
}
