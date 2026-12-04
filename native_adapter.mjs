import { createArenaScene, modelHash } from './arena_scene.mjs';
// Research adapter: invoke only from a verified GrandV script-thread callback.
// Returned vector slots are eight bytes apart in the native result buffer.
const bitBuffer = new ArrayBuffer(4), bitView = new DataView(bitBuffer);
export function floatBits(value) {
  if (!Number.isFinite(value)) throw new TypeError('finite float required');
  bitView.setFloat32(0,value,true); return BigInt(bitView.getUint32(0,true));
}
// GrandV uses distinct four-byte Wasm output slots for the two weather hashes and their blend.
export function createArenaLighting(call, memory, writeString, report=()=>{}) {
  const weatherPtr=480;
  const readInt=name=>call(name,[]).getInt32(0,true);
  const readClock=()=>readInt('GET_CLOCK_HOURS')*3600+readInt('GET_CLOCK_MINUTES')*60+readInt('GET_CLOCK_SECONDS');
  const day=86400, afternoon=16*3600+40*60;
  let previous=null;
  function setClock(seconds){
    const t=((seconds%day)+day)%day;
    call('SET_CLOCK_TIME',[Math.floor(t/3600),Math.floor(t/60)%60,t%60]);
  }
  function readWeather(){
    call('GET_CURR_WEATHER_STATE',[weatherPtr,weatherPtr+4,weatherPtr+8]);
    const v=new DataView(memory.buffer);
    return [v.getUint32(weatherPtr,true),v.getUint32(weatherPtr+4,true),v.getFloat32(weatherPtr+8,true)];
  }
  const daylight=[modelHash('CLEAR'),modelHash('CLOUDS'),0.65];
  function setNatural(enabled){
    if(enabled===Boolean(previous))return;
    if(enabled){
      const weather=readWeather();
      if(!Number.isFinite(weather[2]))throw Error('Could not read arena weather');
      previous={weather,offset:afternoon-readClock(),grade:-1};
      setClock(afternoon);
      call('SET_CURR_WEATHER_STATE',daylight);
      if(readInt('GET_TIMECYCLE_MODIFIER_INDEX')===-1){
        call('SET_TIMECYCLE_MODIFIER',[writeString('NeutralColorCode')]);
        previous.grade=readInt('GET_TIMECYCLE_MODIFIER_INDEX');
        if(previous.grade>=0)call('SET_TIMECYCLE_MODIFIER_STRENGTH',[0.17]);
      }
    }else{
      setClock(readClock()-previous.offset);
      call('SET_CURR_WEATHER_STATE',previous.weather);
      if(previous.grade>=0 && readInt('GET_TIMECYCLE_MODIFIER_INDEX')===previous.grade){
        call('CLEAR_TIMECYCLE_MODIFIER',[]);
      }
      previous=null;
    }
    report({type:'lighting',natural:enabled,clock:readClock(),weather:readWeather(),grade:readInt('GET_TIMECYCLE_MODIFIER_INDEX')});
  }
  return {setNatural};
}
export function createNativeAdapter(factory, engine, descriptors, reportMovement, residentCatalog) {
  // The arena owns its native return, string and shape-test output slots.
  const memory=new WebAssembly.Memory({initial:1,maximum:1});
  const buffers={exports:{memory,source_sdk_result:()=>32}};
  const sdk=factory.createNativeSdk(engine,descriptors,()=>buffers);
  const teams=new Map();
  const officerVariants=new Map();
  let pursuit=null;
  const byName = new Map(Object.entries(descriptors).map(([hash, d]) => [d.name, {hash,d}]));
  function call(name,args) {
    const item=byName.get(name); if(!item) throw Error(`missing native ${name}`);
    if(args.length!==item.d.params.length) throw Error(`wrong argument count for ${name}`);
    sdk.env.native_init(BigInt('0x'+item.hash));
    args.forEach((v,i)=>sdk.env.native_push(item.d.params[i]==='float' ? floatBits(v) : BigInt.asUintN(64,BigInt(v))));
    const pointer=sdk.env.native_call(), buffer=memory.buffer;
    if(!Number.isInteger(pointer) || pointer<0 || pointer+32>buffer.byteLength) throw Error('invalid result pointer');
    return new DataView(buffer,pointer,32);
  }
  function preventKnockdown(ped){
    call('SET_PED_CAN_RAGDOLL',[ped,0]);
    call('SET_PED_RAGDOLL_ON_COLLISION',[ped,0]);
    call('SET_PED_CAN_RAGDOLL_FROM_PLAYER_IMPACT',[ped,0]);
  }
  function protectKyle(ped){
    preventKnockdown(ped);
    call('SET_ENTITY_PROOFS',[ped,0,1,1,0,0,0,0,0]);
  }
  const wanted=()=>call('GET_PLAYER_WANTED_LEVEL',[0]).getInt32(0,true);
  function setWanted(level){
    if(level===0)call('CLEAR_PLAYER_WANTED_LEVEL',[0]);
    else call('SET_PLAYER_WANTED_LEVEL',[0,level,0]);
    call('SET_PLAYER_WANTED_LEVEL_NOW',[0,0]);
    return wanted();
  }
  function healthOf(ped){
    return ['GET_ENTITY_MAX_HEALTH','GET_ENTITY_HEALTH','GET_PED_ARMOUR'].map(n=>call(n,[ped]).getInt32(0,true));
  }
  function restoreHealth(ped,[max,hp,armour]){
    call('SET_ENTITY_MAX_HEALTH',[ped,max]);
    call('SET_ENTITY_HEALTH',[ped,hp,0]);
    call('SET_PED_ARMOUR',[ped,armour]);
  }
  const api = {
    pedModelAvailable(hash){
      return !!call('IS_MODEL_IN_CDIMAGE',[hash]).getInt32(0,true) && !!call('IS_MODEL_A_PED',[hash]).getInt32(0,true);
    },
    requestModel(hash){call('REQUEST_MODEL',[hash]);},
    modelLoaded(hash){return call('HAS_MODEL_LOADED',[hash]).getInt32(0,true)!==0;},
    player(){return call('PLAYER_PED_ID',[]).getInt32(0,true);},
    startPursuit(ped){
      const original=this.player();
      if(call('GET_PLAYER_PED',[0]).getInt32(0,true)!==original)throw Error('Could not identify the local player');
      const kyleHealth=healthOf(ped);
      const base=Math.min(200,kyleHealth[1]);
      pursuit={original,model:this.modelOf(original),health:healthOf(original),ped,base,reserve:0,wanted:wanted(),
        control:call('IS_PLAYER_CONTROL_ON',[0]).getInt32(0,true)};
      call('SET_ENTITY_AS_MISSION_ENTITY',[original,1,0]);
      call('CHANGE_PLAYER_PED',[0,ped,1,0]);
      if(this.player()!==ped)throw Error('Could not start the pursuit on Kyle');
      protectKyle(ped);
      // Allow the arena AI to fight as the player while the spectator camera follows.
      call('SET_PLAYER_CONTROL',[0,0,3584]);
      // The engine caps the local player's health on a ped swap. Keep the
      // remainder of Kyle's arena HP in reserve and spend it on actual damage.
      restoreHealth(ped,[base,base,kyleHealth[2]]);
      pursuit.reserve=Math.max(0,kyleHealth[1]-this.health(ped));
      return this.maintainPursuit();
    },
    replenishPursuit(){
      if(!pursuit || pursuit.reserve<=0 || this.player()!==pursuit.ped)return;
      const {ped,base,reserve}=pursuit;
      const current=call('GET_ENTITY_HEALTH',[ped]).getInt32(0,true);
      if(current<=0 || current>=base)return;
      call('SET_ENTITY_HEALTH',[ped,current+Math.min(reserve,base-current),0]);
      const after=call('GET_ENTITY_HEALTH',[ped]).getInt32(0,true);
      pursuit.reserve-=Math.min(reserve,Math.max(0,after-current));
    },
    maintainPursuit(){
      if(!pursuit || this.player()!==pursuit.ped)throw Error('Kyle is no longer the wanted player');
      const stars=wanted();
      if(stars===5)return stars;
      if(setWanted(5)!==5)throw Error('The game could not apply five stars to Kyle');
      return 5;
    },
    endPursuit(){
      if(!pursuit)return;
      const {original,model,health,control,wanted:previous}=pursuit;
      if(this.player()!==original){
        if(!this.exists(original) || this.modelOf(original)!==model)throw Error('The original player could not be restored');
        call('CHANGE_PLAYER_PED',[0,original,1,0]);
      }
      if(this.player()!==original)throw Error('The game is still controlling Kyle');
      restoreHealth(original,health);
      call('SET_PLAYER_CONTROL',[0,control,0]);
      const restored=setWanted(previous);
      if(restored!==previous)throw Error('The previous wanted level could not be restored');
      pursuit=null;
      reportMovement({type:'pursuit_ended',player:original,stars:restored});
    },
    wanted,
    applyWanted(level){
      const stars=setWanted(level);
      if(stars!==level)throw Error('GrandV could not set the requested wanted level');
      return stars;
    },
    shooting:ped=>!!call('IS_PED_SHOOTING',[ped]).getInt32(0,true),
    beingArrested:()=>!!call('IS_PLAYER_BEING_ARRESTED',[0,1]).getInt32(0,true),
    vehicleOf:ped=>call('GET_VEHICLE_PED_IS_IN',[ped,0]).getInt32(0,true),
    confirmedDead:id=>!!call('IS_ENTITY_DEAD',[id,0]).getInt32(0,true) || call('GET_ENTITY_HEALTH',[id]).getInt32(0,true)<=0,
    cityOfficers(){
      // Layout from CPedPopulation::GetCopsInArea and CommandGetPedType.
      // The proxy binds this adapter only to the two verified engine images.
      const e=engine.exports;
      if(!e.__arena_ped_handle)throw Error('Citywide police need the supported GrandV arena engine');
      const view=new DataView(e.__menyoo_memory.buffer);
      const pointer=at=>Number(view.getBigUint64(at,true));
      const pool=pointer(20159656);
      if(!pool)return [];
      const base=pointer(pool+16), flags=pointer(pool+24);
      const capacity=view.getInt32(pool+32,true),stride=view.getInt32(pool+36,true);
      if(capacity<0 || capacity>65536 || stride<4312 || flags+capacity>view.byteLength ||
         base+capacity*stride>view.byteLength)throw Error('Invalid GrandV pedestrian pool layout');
      const officers=[];
      for(let slot=0;slot<capacity;slot++){
        if(view.getInt8(flags+slot)<0)continue;
        const ped=base+slot*stride;
        // Ped type occupies bits 47..53 of the flags word at offset 4304.
        const type=(view.getUint32(ped+4308,true)>>>15)&127;
        if(type===6 || type===27)officers.push(ped);
      }
      // Convert while still on the game thread, after the read-only pool walk.
      return officers.map(ptr=>e.__arena_ped_handle(BigInt(ptr))).filter(id=>id>0);
    },
    cityTransport(ped){
      const vehicle=this.vehicleOf(ped);
      if(!vehicle)return 'foot';
      if(call('GET_PED_IN_VEHICLE_SEAT',[vehicle,-1,0]).getInt32(0,true)!==ped)return 'passenger';
      if(call('IS_PED_IN_ANY_HELI',[ped]).getInt32(0,true))return 'heli';
      if(call('IS_PED_IN_ANY_PLANE',[ped]).getInt32(0,true))return 'plane';
      if(call('IS_PED_IN_ANY_BOAT',[ped]).getInt32(0,true))return 'boat';
      return 'driver';
    },
    orderCityOfficer(ped,player,point,contact,transport){
      const target=contact?player:0, mission=contact?6:4;
      if(transport==='foot'){
        if(contact)this.attack(ped,player,'officer');
        else this.searchPoint(ped,point,2.6);
      }else if(transport==='passenger'){
        if(contact)call('TASK_VEHICLE_SHOOT_AT_PED',[ped,player,35]);
        else call('TASK_LOOK_AT_COORD',[ped,...point,3000,0,2]);
      }else{
        const v=this.vehicleOf(ped);
        if(transport==='heli')call('TASK_HELI_MISSION',[ped,v,0,target,...point,mission,45,30,-1,70,25,12,0]);
        else if(transport==='plane')call('TASK_PLANE_MISSION',[ped,v,0,target,...point,mission,55,60,-1,120,40,1]);
        else if(transport==='boat')call('TASK_BOAT_MISSION',[ped,v,0,target,...point,mission,25,786603,12,0]);
        else if(contact)call('TASK_VEHICLE_CHASE',[ped,player]);
        else call('TASK_VEHICLE_DRIVE_TO_COORD_LONGRANGE',[ped,v,...point,25,786603,12]);
      }
    },
    standDownCityOfficer:ped=>call('CLEAR_PED_TASKS',[ped]),
    officerAccuracy:ped=>call('GET_PED_ACCURACY',[ped]).getInt32(0,true),
    officerMovement:ped=>call('GET_PED_COMBAT_MOVEMENT',[ped]).getInt32(0,true),
    searchPoint:(ped,p,speed)=>call('TASK_FOLLOW_NAV_MESH_TO_COORD',[ped,...p,speed,-1,2.5,0,40000]),
    civilianWitness(point,subjects){
      for(const type of [4,5]){
        const result=call('GET_CLOSEST_PED',[...point,32,1,0,scratch()+24,0,0,type]);
        const ped=result.getInt32(24,true);
        if(!result.getInt32(0,true) || !ped || subjects.includes(ped) || !this.exists(ped) || this.dead(ped))continue;
        if(![4,5].includes(call('GET_PED_TYPE',[ped]).getInt32(0,true)))continue;
        if(this.scene.seesManhuntPoint(ped,point,subjects))return ped;
      }
      return 0;
    },
    protectKyle,
    exists(entity){return call('DOES_ENTITY_EXIST',[entity]).getInt32(0,true)!==0;},
    attack(ped,opponent,key){
      // The flight controller steers Superman. A melee task would fight that controller.
      if(key!=='superman')call('TASK_COMBAT_PED',[ped,opponent,0,16]);
    },
    modelOf(ped){return call('GET_ENTITY_MODEL',[ped]).getUint32(0,true);},
    isMission(ped){return call('IS_ENTITY_A_MISSION_ENTITY',[ped]).getInt32(0,true)!==0;},
    health(ped){
      const hp=call('GET_ENTITY_HEALTH',[ped]).getInt32(0,true);
      return pursuit?.ped===ped && hp>0?Math.min(pursuit.base,hp)+pursuit.reserve:hp;
    },
    releaseModel(hash){call('SET_MODEL_AS_NO_LONGER_NEEDED',[hash]);},
    dead(ped){return call('IS_PED_DEAD_OR_DYING',[ped,1]).getInt32(0,true)!==0;},
    onScreen(ped){return call('IS_ENTITY_ON_SCREEN',[ped]).getInt32(0,true)!==0;},
    createTeams(){
      for(const [team,label] of [['Heroes','GV_ARENA_HEROES'],['Police','GV_ARENA_POLICE']]){
        const hash=call('ADD_RELATIONSHIP_GROUP',[writeString(label),scratch()+24]).getUint32(24,true);
        if(!hash)throw Error('Could not create '+team+' relationship group');
        teams.set(team,hash);
        call('SET_RELATIONSHIP_BETWEEN_GROUPS',[0,hash,hash]);
      }
      for(const [a,b] of [['Heroes','Police'],['Police','Heroes']])call('SET_RELATIONSHIP_BETWEEN_GROUPS',[5,teams.get(a),teams.get(b)]);
    },
    removeTeams(){for(const hash of teams.values())call('REMOVE_RELATIONSHIP_GROUP',[hash]);teams.clear();},
    prepare(ped,hero,coop){
      call('SET_ENTITY_AS_MISSION_ENTITY',[ped,1,1]);
      const hp = hero.team==='Police'?300:{batman:450,superman:600,wonderwoman:760,jackedkyle:1200}[hero.key];
      call('SET_ENTITY_MAX_HEALTH',[ped,hp]);
      call('SET_ENTITY_HEALTH',[ped,hp,0]);
      call('SET_ENTITY_PROOFS',[ped,0,1,1,0,0,0,0,0]);
      if(coop){
        call('SET_PED_RELATIONSHIP_GROUP_HASH',[ped,teams.get(hero.team)]);
        call('SET_CAN_ATTACK_FRIENDLY',[ped,0,0]);
      }
      if(hero.team==='Police'){
        call('SET_PED_ARMOUR',[ped,hero.tactical?100:75]);
        call('GIVE_WEAPON_TO_PED',[ped,hero.tactical?0x83BF0278:0x1B06D571,240,0,1]);
      }
      if(hero.key==='jackedkyle')protectKyle(ped);
      if(hero.key==='superman'){
        preventKnockdown(ped);
        call('SET_ENTITY_INVINCIBLE',[ped,1]);
        call('SET_ENTITY_PROOFS',[ped,1,1,1,1,1,1,1,1]);
        call('SET_ENTITY_HAS_GRAVITY',[ped,0]);
        call('FREEZE_ENTITY_POSITION',[ped,1]);
        call('TASK_STAND_STILL',[ped,-1]);
      }
      if(hero.key==='wonderwoman'){
        call('SET_ENTITY_MAX_SPEED',[ped,24]);
        call('SET_PED_COMBAT_MOVEMENT',[ped,3]);
      }
      call('SET_PED_SUFFERS_CRITICAL_HITS',[ped,0]);
      call('SET_BLOCKING_OF_NON_TEMPORARY_EVENTS',[ped,1]);
      call('SET_PED_COMBAT_ABILITY',[ped,2]);
      call('SET_PED_DEFAULT_COMPONENT_VARIATION',[ped]);
      call('SET_PED_FLEE_ATTRIBUTES',[ped,0,0]);
      call('SET_PED_COMBAT_ATTRIBUTES',[ped,46,1]);
      if(hero.team==='Police'){
        // The local VI Police and Law_Swat profiles both allow cover and advancing.
        call('SET_PED_COMBAT_ATTRIBUTES',[ped,0,1]);
        call('SET_PED_COMBAT_MOVEMENT',[ped,2]);
        call('SET_PED_FIRING_PATTERN',[ped,modelHash('FIRING_PATTERN_BURST_FIRE')]);
        if(hero.tactical)call('SET_PED_ACCURACY',[ped,45]);
        const serial=officerVariants.get(hero.hash)??Math.floor(Math.random()*100);
        officerVariants.set(hero.hash,serial+1);
        return varyUniform(ped,serial);
      }
    },
    spawn(model,pos,type=4){if(!pos || ![pos.x,pos.y,pos.z].every(Number.isFinite)) throw Error('invalid spawn position');return call('CREATE_PED',[type,model,pos.x,pos.y,pos.z,0,0,0]).getInt32(0,true);},
    remove(ped){this.removeEntity(ped,'DELETE_PED');},
    removeEntity(ped,native){
      if(!Number.isInteger(ped)||ped<=0) throw Error('invalid ped');
      if(!this.isMission(ped)) throw Error('NPC ownership cannot be confirmed');
      const scratch=buffers.exports.source_sdk_result()+24;
      new DataView(memory.buffer).setInt32(scratch,ped,true);
      call(native,[scratch]);
    },
  };
  const scratch=()=>buffers.exports.source_sdk_result();
  const writeString=(text,dest=160)=>{
    const bytes=new TextEncoder().encode(text+'\0');
    if(bytes.length>128)throw Error('Arena native string too long');
    new Uint8Array(memory.buffer,dest,bytes.length).set(bytes);
    return dest;
  };
  api.verticalBounds=hash=>{
    const base=600;
    call('GET_MODEL_DIMENSIONS',[hash,base,base+24]);
    const v=new DataView(memory.buffer,base,48);
    return [v.getFloat32(16,true),v.getFloat32(40,true)];
  };
  api.roadNode=(point,n=1)=>{
    const base=560;
    if(!call('GET_NTH_CLOSEST_VEHICLE_NODE_WITH_HEADING',[...point,n,base,base+24,base+28,1,3,0]).getInt32(0,true))return null;
    const data=new DataView(memory.buffer,base,32);
    const coords=[0,8,16].map(i=>data.getFloat32(i,true)), heading=data.getFloat32(24,true)*Math.PI/180;
    return coords.every(Number.isFinite) && Number.isFinite(heading)?{coords,heading}:null;
  };
  api.startRoutineScenario=(ped,name)=>call('TASK_START_SCENARIO_IN_PLACE',[ped,writeString(name),0,1]);
  api.usingRoutineScenario=(ped,name)=>!!call('IS_PED_USING_SCENARIO',[ped,writeString(name)]).getInt32(0,true);
  const animDicts=new Set();
  api.requestPose=dict=>{
    if(!animDicts.has(dict)){
      call('REQUEST_ANIM_DICT',[writeString(dict)]);animDicts.add(dict);
    }
  };
  api.playPose=(ped,dict,clip,ms)=>{
    const d=writeString(dict), c=writeString(clip,320);
    if(!call('HAS_ANIM_DICT_LOADED',[d]).getInt32(0,true))return false;
    // Use the secondary task slot so normal combat can continue after blend-out.
    call('TASK_PLAY_ANIM',[ped,d,c,6,-6,ms,ms<0?33:32,0,0,0,0]);
    return true;
  };
  const bodyClips=new Map();
  api.playFullBody=(ped,dict,clip,ms)=>{
    const d=writeString(dict),c=writeString(clip,320);
    if(!call('HAS_ANIM_DICT_LOADED',[d]).getInt32(0,true))return false;
    // Full-body secondary slot keeps the combat task available after recovery.
    call('TASK_PLAY_ANIM',[ped,d,c,8,-6,ms,ms<0?33:32,0,0,0,0]);
    bodyClips.set(ped,{dict,clip,ms,started:null});
    return true;
  };
  api.posePhase=(ped,dict,clip)=>{
    const played=bodyClips.get(ped);
    if(!played || played.dict!==dict || played.clip!==clip || !api.isPlayingPose(ped,dict,clip))return null;
    if(played.ms<0)return 0;
    // The browser build exposes playback detection and a simulation clock.
    // Start contact timing on the first confirmed playing frame, including after pauses.
    const now=call('GET_GAME_TIMER',[]).getUint32(0,true);
    if(played.started===null)played.started=now;
    return Math.min(1,((now-played.started)>>>0)/played.ms);
  };
  api.isPlayingPose=(ped,dict,clip)=>!!call('IS_ENTITY_PLAYING_ANIM',[ped,writeString(dict),writeString(clip,320),3]).getInt32(0,true);
  api.stopPose=(ped,dict,clip)=>call('STOP_ANIM_TASK',[ped,writeString(dict),writeString(clip,320),-5]);
  api.releasePoses=()=>{
    for(const dict of animDicts)call('REMOVE_ANIM_DICT',[writeString(dict)]);
    animDicts.clear();bodyClips.clear();
  };
  api.raycast=(origin,desired,ignore,mask,strict=false)=>{
    const ray=call('START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE',[...origin,...desired,mask,ignore,7]).getInt32(0,true);
    if(!ray)return strict?{unresolved:true}:null;
    const status=call('GET_SHAPE_TEST_RESULT',[ray,80,88,112,136]).getInt32(0,true);
    const data=new DataView(memory.buffer);
    if(status!==2)return strict?{unresolved:true}:null;
    if(!data.getInt32(80,true))return null;
    const hit=[88,96,104].map(off=>data.getFloat32(off,true));
    return hit.every(Number.isFinite)?{point:hit,entity:data.getInt32(136,true)}:strict?{unresolved:true}:null;
  };
  api.clipSegment=(origin,desired,ignore,mask=17)=>{
    const hit=api.raycast(origin,desired,ignore,mask)?.point;
    if(!hit)return desired;
    const d=Math.hypot(...hit.map((v,i)=>v-origin[i]));
    if(!Number.isFinite(d))return desired;
    return hit.map((v,i)=>origin[i]+(v-origin[i])*Math.max(0,1-0.45/Math.max(d,0.01)));
  };
  api.lighting=createArenaLighting(call,memory,writeString,reportMovement);
  // Cycle through this model's own faces before changing the uniform textures.
  function varyUniform(ped,serial){
    const read=(name,args)=>call(name,args).getInt32(0,true);
    const heads=[],draws=read('GET_NUMBER_OF_PED_DRAWABLE_VARIATIONS',[ped,0]);
    for(let draw=0;draw<draws;draw++){
      const textures=read('GET_NUMBER_OF_PED_TEXTURE_VARIATIONS',[ped,0,draw]);
      for(let texture=0;texture<textures;texture++)heads.push({draw,texture});
    }
    heads.sort((a,b)=>a.texture-b.texture || a.draw-b.draw);
    if(heads.length){
      const {draw,texture}=heads[serial%heads.length];
      call('SET_PED_COMPONENT_VARIATION',[ped,0,draw,texture,0]);
      serial=Math.floor(serial/heads.length);
    }
    const appearance=[];
    for(const slot of [0,3,4]){
      const draw=read('GET_PED_DRAWABLE_VARIATION',[ped,slot]);
      if(slot!==0 && draw>=0){
        const variants=read('GET_NUMBER_OF_PED_TEXTURE_VARIATIONS',[ped,slot,draw]);
        if(variants>1){
          call('SET_PED_COMPONENT_VARIATION',[ped,slot,draw,serial%variants,0]);
          serial=Math.floor(serial/variants);
        }
      }
      appearance.push([read('GET_PED_DRAWABLE_VARIATION',[ped,slot]),read('GET_PED_TEXTURE_VARIATION',[ped,slot])]);
    }
    const hats=read('GET_NUMBER_OF_PED_PROP_DRAWABLE_VARIATIONS',[ped,0]);
    if(hats>0){
      const styles=[[-1,0]];
      for(let hat=0;hat<hats;hat++){
        const textures=read('GET_NUMBER_OF_PED_PROP_TEXTURE_VARIATIONS',[ped,0,hat]);
        for(let texture=0;texture<textures;texture++)styles.push([hat,texture]);
      }
      const [hat,texture]=styles[serial%styles.length];
      if(hat<0)call('CLEAR_PED_PROP',[ped,0,0]);
      else call('SET_PED_PROP_INDEX',[ped,0,hat,texture,1,0]);
    }
    appearance.push([read('GET_PED_PROP_INDEX',[ped,0,0]),read('GET_PED_PROP_TEXTURE_INDEX',[ped,0])]);
    return appearance;
  }
  api.scene=createArenaScene(call,api,scratch,()=>writeString('DEFAULT_SCRIPTED_CAMERA'),floatBits,reportMovement,residentCatalog);
  return api;
}
