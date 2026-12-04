import { createOfficerCase, sixStarReserveSize } from './arena_six_star.mjs';
import { modelHash } from "./arena_scene.mjs";

// One playable pursuit. Native dispatch remains active alongside this finite roster.
export class ArenaManhunt {
  constructor(api, emit, startingStars) {
    this.api=api; this.emit=emit; this.startingStars=startingStars;
    this.state='idle'; this.units=[]; this.models=[]; this.previousStars=null;
    this.nextScan=0; this.nextDispatch=0; this.attempt=0;
    this.clearCase();
  }
  clearCase(){
    this.case?.standDown();
    this.case=createOfficerCase(this.api,this.emit);
    this.lastPoint=null; this.lastSeen=-Infinity; this.shot=null; this.nextReport=0;
    this.reportedVehicle=0; this.weaponHeat=false; this.lastPhase=''; this.lastStatus='';
  }
  start(){
    const {api}=this;
    this.state='manhunt';
    this.models=['s_m_y_cop_01','s_f_y_cop_01','s_m_y_swat_01'].map(modelHash).filter(hash=>api.pedModelAvailable(hash));
    for(const hash of this.models)api.requestModel(hash);
    this.emit({type:'loading',names:['Manhunt'],manhunt:true});
  }
  owns(unit){
    return this.api.exists(unit.ped) && this.api.modelOf(unit.ped)===unit.hash && this.api.isMission(unit.ped);
  }
  releaseUnits(){
    for(const u of [...this.units]){
      if(this.owns(u)){
        this.api.remove(u.ped);
        if(this.owns(u))throw Error('Could not release a manhunt officer');
      }
      this.units.splice(this.units.indexOf(u),1);
    }
  }
  dispatch(stars,point,now){
    if(now<this.nextDispatch || this.units.length>=(this.case.escalated?6+sixStarReserveSize:stars+1) || !this.models.length)return;
    this.nextDispatch=now+650;
    const slot=this.units.length, tactical=slot>=4, swat=modelHash('s_m_y_swat_01');
    const patrol=this.models.filter(h=>h!==swat);
    const hash=tactical && this.models.includes(swat)?swat:patrol[slot%patrol.length]??this.models[0];
    if(!this.api.modelLoaded(hash))return;
    const angle=(slot*2.4+this.attempt++*.8), radius=19+4*(slot%3);
    const at=this.api.scene.place(point,Math.cos(angle)*radius,Math.sin(angle)*radius);
    if(!at)return;
    const ped=this.api.spawn(hash,at,6);
    if(!ped || !this.api.exists(ped))return;
    const unit={ped,hash:this.api.modelOf(ped),order:''};
    this.units.push(unit);
    this.api.prepare(ped,{team:'Police',tactical:hash===swat},false);
    if(unit.hash!==hash)throw Error('The game substituted a manhunt officer model');
    this.case.track(ped,unit.hash);
    this.emit({type:'manhunt_dispatch',unit:slot+1,profile:hash===swat?'SWAT':'Patrol',stars,
      accuracy:this.api.officerAccuracy(ped),movement:this.api.officerMovement(ped)});
  }
  tick(now){
    const api=this.api, player=api.player();
    if(!player || !api.exists(player))return;
    if(this.previousStars===null){
      this.previousStars=api.wanted();
      if(this.startingStars>this.previousStars)api.applyWanted(this.startingStars);
    }
    if(api.shooting(player))this.shot={time:now,point:api.scene.locationOf(player)};
    if(now<this.nextScan)return;
    this.nextScan=now+320;
    let stars=api.wanted();
    if(api.dead(player) || api.beingArrested()){
      if(this.lastPhase!=='Detained or down'){this.releaseUnits();this.clearCase();}
      this.status(stars,'Detained or down',0);return;
    }
    const previous=this.case.deaths;
    this.case.update(now,player,stars>0);
    if(stars>0 && this.case.deaths>previous){
      const response=Math.min(5,this.case.deaths+1);
      if(response>stars)stars=api.applyWanted(response);
    }
    const pos=api.scene.locationOf(player), vehicle=api.vehicleOf(player);
    let active=this.units.filter(u=>this.owns(u) && !api.dead(u.ped));
    const witness=(observer,p,subjects)=>api.scene.seesManhuntPoint(observer,p,subjects);
    const subjects=vehicle?[player,vehicle]:[player];
    const patrols=this.case.cityUnits;
    const observers=[...active,...patrols];
    const spotted=observers.some(u=>witness(u.ped,pos,subjects));
    let reason='';
    if(this.shot && now-this.shot.time<=650 && now>=this.nextReport){
      const at=this.shot.point;
      const observer=observers.find(u=>witness(u.ped,at,subjects));
      const civilian=!observer && api.civilianWitness(at,subjects);
      if(observer || civilian){
        reason=observer?'Officer reported gunfire':'Civilian reported gunfire';
        this.weaponHeat=true;
        this.lastPoint=at.slice();this.lastSeen=now;
        const next=Math.min(5,stars+1);
        if(next>stars)stars=api.applyWanted(next);
        this.nextReport=now+7000;
        this.emit({type:'manhunt_report',reason,stars});
      }
    }
    this.shot=null;
    if(stars===0){
      if(this.units.length || this.lastPoint){this.releaseUnits();this.clearCase();}
      this.status(0,'Clear',0);return;
    }
    if(spotted){
      if(this.lastPhase==='Searching' && vehicle && vehicle===this.reportedVehicle && now-this.lastSeen>=3000){
        stars=api.applyWanted(Math.min(5,stars+1));
        this.emit({type:'manhunt_report',reason:'Reported vehicle identified again',stars});
      }
      this.lastPoint=pos.slice();this.lastSeen=now;
      if(vehicle)this.reportedVehicle=vehicle;
    }
    // A new native alert supplies the initial call location once. An unseen
    // moving player never silently updates the search destination.
    if(!this.lastPoint)this.lastPoint=pos.slice();
    const displayedStars=this.case.escalated?6:stars;
    this.dispatch(displayedStars,this.lastPoint,now);
    active=this.units.filter(u=>this.owns(u) && !api.dead(u.ped));
    const phase=spotted?'In sight':now-this.lastSeen<2200?'Contact reported':'Searching';
    const order=spotted && stars>=2?'engage':spotted?'approach':'search';
    for(const u of active){
      const distance=u.goal?Math.hypot(...u.goal.map((v,i)=>v-this.lastPoint[i])):Infinity;
      if(order===u.order && (order==='engage' || distance<4))continue;
      if(order==='engage')api.attack(u.ped,player,'officer');
      else api.searchPoint(u.ped,this.lastPoint,order==='approach'?1.8:2.6);
      u.order=order;u.goal=this.lastPoint.slice();
    }
    this.case.direct(now,player,this.lastPoint,spotted);
    this.status(displayedStars,phase,active.length+(this.case.escalated?patrols.length:0));
  }
  status(stars,phase,active){
    const key=[stars,phase,active,this.weaponHeat,this.reportedVehicle,this.case.deaths].join('/');
    this.lastPhase=phase;
    if(key===this.lastStatus)return;
    this.lastStatus=key;
    this.emit({type:'manhunt_status',stars,phase,active,deaths:this.case.deaths,weaponHeat:this.weaponHeat,vehicleHeat:!!this.reportedVehicle});
  }
  stop(){
    try{
      this.case.standDown();
      this.releaseUnits();
      if(this.previousStars!==null)this.api.applyWanted(this.previousStars);
      for(const hash of this.models)this.api.releaseModel(hash);
      this.models=[];this.state='done';
      this.emit({type:'done',errors:[]});
    }catch(error){
      this.state='cleanup_failed';this.emit({type:'cleanup_failed',errors:[error.message]});throw error;
    }
  }
}
