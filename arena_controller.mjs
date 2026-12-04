import { createOfficerCase, sixStarReserveSize } from './arena_six_star.mjs';
// Spawn once per round. Eliminations latch until a new controller is created.
export class ArenaController {
  constructor(api, roster, emit = () => {}, policeHash = null, previousSite = null, tacticalHash = null, dailyLife = false, showdown = false) {
    this.showdown=showdown;
    if(showdown && (dailyLife || policeHash!==null || roster.length!==4))throw Error('Heroes Showdown needs all four fighters');
    this.dailyLife=dailyLife;
    if(dailyLife && (roster.length || policeHash!==null || tacticalHash!==null))throw Error('Daily life takes civilians only');
    this.pursuit=tacticalHash!==null;
    if(this.pursuit && (policeHash===null || roster.length!==1 || roster[0].key!=='jackedkyle'))throw Error('Select Jacked Kyle for the five-star pursuit');
    if ((!dailyLife && roster.length < (this.pursuit?1:2)) || roster.length > 4 || new Set(roster.map(h=>h.hash)).size !== roster.length) {
      throw Error('Choose two to four distinct fighters');
    }
    this.api=api; this.scene=api.scene; this.roster=roster; this.emit=emit;
    this.coop = policeHash !== null;
    if(this.pursuit){this.case=createOfficerCase(api,emit);this.tacticalHash=tacticalHash;}
    this.combatants = roster.map(hero=>({...hero,team:this.coop?'Heroes':hero.key}));
    if(this.coop){
      const patrol=Array.isArray(policeHash)?policeHash:[policeHash];
      if(!patrol.length)throw Error('No patrol officer models were found in the installed assets.');
      for(let i=1;i<=6;i++){
        const tactical=this.pursuit && i>2;
        this.combatants.push({key:'officer'+i,name:tactical?'NOOSE '+(i-2):'Officer '+i,
          hash:tactical?tacticalHash:patrol[(i-1)%patrol.length],team:'Police',tactical});
      }
    }
    this.distance=12;this.center=previousSite;this.siteAttempt=0;this.nextSiteProbe=0;
    this.peds=[]; this.requested=[]; this.alive=[]; this.state='idle';
    this.view='auto'; this.subject=null; this.following=null;
    this.verifyHoldAt=Infinity;this.nextDecision=0; this.nextSample=0; this.nextFrame=0; this.nextSwitch=0;
  }

  start(now) {
    if (this.state!=='idle') throw Error('Round already started');
    this.state='loading'; this.scene.preloadMovement(this.roster,this.coop); this.started=now; this.loadDeadline=now+60000;
    for (const hash of new Set([...this.combatants.map(h=>h.hash),...this.scene.models])) {
      this.api.requestModel(hash); this.requested.push(hash);
    }
    this.emit({type:'loading',names:this.roster.map(h=>h.name),coop:this.coop,dailyLife:this.dailyLife});
  }

  load(now) {
    const missing=this.combatants.filter(h=>!this.api.modelLoaded(h.hash));
    if(now>=this.loadDeadline && this.dailyLife)throw Error(this.scene.models.some(m=>!this.api.modelLoaded(m))?'The neighborhood models could not finish streaming':'Could not find level ground for the neighborhood');
    if(now>=this.loadDeadline)throw Error(missing.length?'Model streaming timed out for '+missing.map(h=>h.name).join(', '):'Could not find level ground for the fighters');
    if(missing.length || ((this.dailyLife || now-this.started<6000) && this.scene.models.some(m=>!this.api.modelLoaded(m))))return;
    const player=this.api.player();
    if(!player || !this.api.exists(player))return;
    if(now<this.nextSiteProbe)return;
    this.nextSiteProbe=now+220;
    const siteFinder=this.showdown?'showdownCenter':this.dailyLife?'neighborhoodCenter':'streetCenter';
    const findSite=this.scene[siteFinder] || this.scene.streetCenter;
    const center=findSite.call(this.scene,player,this.siteAttempt++,this.center);
    if(!center)return;
    const sitesReady=this.scene.planRoutineSites?.(center);
    if(this.dailyLife && sitesReady===false)return;
    const heroLine=[[-4,-4],[0,-5],[4,-4],[0,-9]];
    const policeLine=[[-9,11],[-5,15],[0,12],[5,15],[9,11],[0,21]];
    const ring=this.showdown?[[-11,-8],[11,8],[-11,8],[11,-8]]:this.roster.length===2?[[-2.5,0],[2.5,0]]:[[-3,0],[3,0],[0,4],[0,-4]];
    const layout=this.coop ? [...heroLine.slice(0,this.roster.length),...policeLine] : ring.slice(0,this.roster.length);
    let positions;
    for(const scale of [1,0.65]){
      positions=layout.map(([dx,dy])=>this.scene.place(center,dx*scale,dy*scale));
      if(positions.every(Boolean))break;
    }
    if(positions.some(p=>!p))return;
    this.center=center;
    if(this.coop)this.api.createTeams();
    this.reservePositions=positions.slice(this.roster.length);
    for(const [i,hero] of this.combatants.entries())this.spawnFighter(hero,positions[i],now,i);
    if(this.pursuit){
      const kyle=this.peds[0];
      const stars=this.api.startPursuit(kyle.ped);
      this.emit({type:'wanted',name:kyle.name,ped:kyle.ped,stars});
    }
    const counts=this.scene.spawnStreet(center,this.dailyLife,this.showdown);
    if(this.dailyLife && !counts.civilian)throw Error('No residents could spawn here. Try starting Daily life again.');
    this.scene.initRoundActors?.(this.peds);
    this.emit({type:'street',...counts});
    this.state=this.dailyLife?'daily':'fighting'; this.alive=this.peds.slice();
  }

  spawnFighter(hero,point,now,i){
    const ped=this.api.spawn(hero.hash,point,hero.team==='Police'?6:4);
    if(!ped || !this.api.exists(ped))throw Error('Could not spawn '+hero.name);
    const fighter={...hero,ped,actualModel:this.api.modelOf(ped),target:null,eliminated:false,
      specialAt:now+1800+i*650,powerIndex:this.coop && hero.key==='jackedkyle'?2:0};
    this.peds.push(fighter);
    const appearance=this.api.prepare(ped,hero,this.coop);
    if(fighter.actualModel!==hero.hash)throw Error('Game returned a different model for '+hero.name);
    this.emit({type:'spawn',name:hero.name,ped,hash:fighter.actualModel,appearance});
    if(hero.team==='Police')this.case?.track(ped,fighter.actualModel);
    return fighter;
  }

  dispatchReserve(now){
    for(let i=0;i<sixStarReserveSize;i++){
      const x=(i%2?1:-1)*(10+i*2), y=17+3*i;
      const point=this.scene.place(this.center,x,y) || this.reservePositions[i];
      const hero={key:'reserve'+i,name:'NOOSE Reserve '+(i+1),hash:this.tacticalHash,team:'Police',tactical:true};
      const fighter=this.spawnFighter(hero,point,now,this.peds.length);
      this.scene.addOfficer?.(fighter);
    }
  }

  setView(mode, distance=12) {
    this.distance=distance;
    if(this.view!==mode){if(this.view==='free')this.scene.leaveFreeView?.();this.view=mode;this.nextSwitch=0;}
  }

  camera(now) {
    if(this.view==='free'){
      const input=this.readFreeCamera?.()||{};
      this.scene.freeView(this.center,input,now);
      const entered=this.following!=='free';
      if(entered || input.keys || input.dx || input.dy || input.zoom || input.reset)this.freeDirty=true;
      if(entered || ((this.freeDirty || this.freeState!==this.state) && now>=this.nextFreeReport)){
        const info=this.scene.cameraInfo();
        this.emit({type:'camera',name:'Free camera',state:this.state,...info});
        this.freeDirty=!info.rendering || info.gameplay;
        this.freeState=this.state;this.nextFreeReport=now+240;
      }
      this.following='free';this.subject=null;return;
    }
    let fighter=null;
    const heroes=this.alive.filter(f=>f.team!=='Police');
    const candidates=heroes.length?heroes:this.alive;
    if(this.state==='fighting' && candidates.length){
      fighter=candidates.find(f=>f.key===this.view);
      if(!fighter){
        const previous=candidates.indexOf(this.subject);
        fighter=previous>=0 && now<this.nextSwitch ? this.subject : candidates[(previous+1)%candidates.length];
      }
    }
    if(fighter!==this.subject || now>=this.nextSwitch)this.nextSwitch=now+7500;
    const enemy=fighter && (this.alive.find(f=>f.ped===fighter.target)||this.alive.find(f=>f.team!==fighter.team));
    if(fighter)this.scene.follow(fighter,enemy,this.distance,now);
    else this.scene.holdBattlefield(this.center,this.distance,now);
    const subjectKey=fighter?.key||'battlefield';
    const verifyHold=now>=this.verifyHoldAt;
    if(this.following!==subjectKey || this.lastDistance!==this.distance || verifyHold){
      if(verifyHold)this.verifyHoldAt=Infinity;
      this.following=subjectKey;this.lastDistance=this.distance;
      this.emit({type:'camera',name:fighter?.name||'Battlefield',state:this.state,distance:this.distance,...this.scene.cameraInfo()});
    }
    this.subject=fighter;
  }

  decide(now) {
    for(const f of this.peds){
      if(!f.eliminated && (!this.matches(f)||this.api.dead(f.ped)||this.api.health(f.ped)<=0)){
        f.eliminated=true;
        this.emit({type:'knockout',name:f.name,ped:f.ped});
      }
    }
    if(this.pursuit && !this.peds[0].eliminated){
      const hadSix=this.case.escalated;
      if(this.case.update(now,this.peds[0].ped) && !hadSix){
        this.dispatchReserve(now);
        this.emit({type:'wanted',name:this.peds[0].name,ped:this.peds[0].ped,stars:6});
      }
    }
    this.alive=this.peds.filter(f=>!f.eliminated);
    if(this.case?.escalated && !this.peds[0].eliminated){
      const player=this.peds[0].ped, point=this.scene.locationOf(player);
      const patrols=this.case.cityUnits;
      const witness=this.alive.filter(f=>f.team==='Police').concat(patrols)
        .some(f=>this.scene.seesManhuntPoint(f.ped,point,[player]));
      if(witness || !this.lastReport)this.lastReport=witness?point:this.center.slice();
      this.case.direct(now,player,this.lastReport,witness);
    }
    if(this.case?.escalated)this.alive.push(...this.case.cityUnits);
    const remainingTeams=new Set(this.alive.map(f=>f.team));
    if(now>=this.nextSample || remainingTeams.size<2){
      this.nextSample=now+1500;
      this.emit({type:'health',fighters:this.peds.map(f=>({name:f.name,
        hp:this.matches(f)?this.api.health(f.ped):0,alive:!f.eliminated,team:f.team})),...this.scene.totals()});
    }
    if(remainingTeams.size<2){
      this.state='aftermath'; this.verifyHoldAt=now+10000;
      if(this.pursuit){this.case.standDown();this.api.endPursuit();}
      this.scene.celebrate?.(this.alive.find(f=>f.key==='jackedkyle'));
      const winner=this.pursuit && this.alive[0]?.team==='Heroes'?this.alive[0].name:
        this.coop?this.alive[0]?.team:this.alive[0]?.name;
      this.emit({type:'result',winner:winner||null,coop:this.coop,reason:'elimination'});
      return;
    }
    if(this.pursuit)this.api.maintainPursuit();
    for(const [i,fighter] of this.alive.entries()){
      if(fighter.city || (fighter.key==='jackedkyle' && this.scene.kyleBusy?.()))continue;
      const enemies=this.coop?this.alive.filter(f=>f.team!==fighter.team):null;
      let target=this.coop?(enemies.find(f=>f.ped===fighter.target)||enemies[this.peds.indexOf(fighter)%enemies.length]):this.alive[(i+1)%this.alive.length];
      if(this.showdown){
        const rivals=this.alive.filter(other=>other!==fighter);
        const prior=rivals.findIndex(other=>other.ped===fighter.target);
        if(prior>=0 && now<fighter.switchAt)target=rivals[prior];
        else{
          target=prior<0?target:rivals[(prior+1)%rivals.length];
          fighter.switchAt=now+6500+i*250;
        }
      }
      if(this.api.dead(fighter.ped)||this.api.dead(target.ped))continue;
      if(fighter.team==='Police' && this.scene.officerBusy?.(fighter.ped))continue;
      if(fighter.target!==target.ped){
        this.api.attack(fighter.ped,target.ped,fighter.key);fighter.target=target.ped;
        this.emit({type:'attack',from:fighter.name,to:target.name});
      }
      if(fighter.team!=='Police' && now>=fighter.specialAt){
        const kyle=fighter.key==='jackedkyle';
        const opponent=kyle && enemies ? (this.scene.nearestOpponent?.(fighter,enemies)||target) : target;
        const move=this.scene.usePower(fighter,opponent,fighter.powerIndex++,now,this.alive);
        const recovery=kyle?1700:fighter.key==='superman'?2050:fighter.key==='wonderwoman'?2650:4400;
        fighter.specialAt=now+(move?recovery:400);
        if(move){
          if(!kyle)this.scene.observeFight?.(fighter);
          this.emit({type:'move',from:fighter.name,to:opponent.name,move});
        }
      }
    }
  }

  interviewCamera(now){
    if(!this.faceId){this.rejectedFace=0;return false;}
    if(this.rejectedFace===this.faceId)return false;
    const name=this.scene.faceWitness(this.faceId,now);
    if(!name){
      this.rejectedFace=this.faceId;
      this.emit({type:'face_view_unavailable',id:this.faceId});
      return false;
    }
    this.rejectedFace=0;
    if(this.following!=='interview'+this.faceId){
      this.following='interview'+this.faceId;
      this.emit({type:'camera',name,state:'interview',...this.scene.cameraInfo()});
    }
    return true;
  }

  tick(now) {
    if(this.state==='loading')this.load(now);
    if(!['daily','fighting','aftermath'].includes(this.state) || now<this.nextFrame)return;
    if(this.state==='daily'){
      this.nextFrame=now+45;
      if(this.interviewCamera(now))return;
      const leavingInterview=this.following?.startsWith('interview');
      if(!this.scene.followResident(this.resident||1,this.distance,now))this.scene.holdBattlefield(this.center,this.distance,now);
      this.following='civilian';
      if(leavingInterview)this.emit({type:'camera',name:'Resident',state:'daily',...this.scene.cameraInfo()});
      return;
    }
    this.nextFrame=now+(this.state==='aftermath'?50:10);
    if(this.pursuit && this.state==='fighting')this.api.replenishPursuit();
    if(this.state==='fighting' && now>=this.nextDecision){
      this.nextDecision=now+200;this.decide(now);
    }
    if(this.state==='fighting')this.scene.frame(now,this.alive);
    if(this.view==='free' || !this.interviewCamera(now))this.camera(now);
  }

  matches(f) {
    return this.api.exists(f.ped) && this.api.modelOf(f.ped)===f.actualModel && this.api.isMission(f.ped);
  }

  stop() {
    const failed=[];
    try { this.emit({type:'collateral',...this.scene.totals()}); }
    catch(error){failed.push(error.message);}
    try { this.api.lighting.setNatural(false); } catch(error){failed.push(error.message);}
    if(this.pursuit){
      try{this.case.standDown();}catch(error){failed.push(error.message);}
      try{this.api.endPursuit();}catch(error){failed.push(error.message);}
    }
    try { this.scene.close(); if(this.following)this.emit({type:'camera_released',...this.scene.cameraInfo()}); }
    catch(error){failed.push(error.message);}
    for(const f of [...this.peds]){
      try{
        if(this.api.exists(f.ped)){
          if(this.pursuit && f.ped===this.api.player())throw Error('Restore the original player before removing Kyle');
          if(!this.matches(f))throw Error('Lost ownership of '+f.name);
          this.api.remove(f.ped);
          if(this.api.exists(f.ped))throw Error('Could not remove '+f.name);
        }
        this.peds.splice(this.peds.indexOf(f),1);
        this.emit({type:'removed',name:f.name,ped:f.ped});
      }catch(error){failed.push(error.message);}
    }
    if(this.coop && !this.peds.length){
      try{this.api.removeTeams();}catch(error){failed.push(error.message);}
    }
    for(const m of this.requested.splice(0))this.api.releaseModel(m);
    this.state=failed.length?'cleanup_failed':'done';
    this.emit({type:this.state,errors:failed});
    if(failed.length)throw Error(failed.join(', '));
  }
}
