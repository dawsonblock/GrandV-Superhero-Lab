import { createCivilianRoutines } from './arena_routines.mjs';
import { createArenaWitnesses } from './arena_witnesses.mjs';
import { createArenaSquad } from './arena_squad.mjs';
import { createFaceExchange } from './arena_face_exchange.mjs';
import { sweptDistance, breathStrength } from './arena_superman.mjs';
import { createFreeCamera } from './arena_free_camera.mjs';
import { createGroundMovement, leadPoint } from './arena_movement.mjs';
import { createHulkCombat, hulkDictionary } from './arena_hulk.mjs';
// Scene entities belong to one local round. All distances below use game-world units.
export function modelHash(name) {
  let hash = 0;
  for (const letter of name.toLowerCase()) {
    hash = (hash + letter.charCodeAt(0)) >>> 0;
    hash = (hash + (hash << 10)) >>> 0;
    hash ^= hash >>> 6;
  }
  hash = (hash + (hash << 3)) >>> 0;
  hash ^= hash >>> 11;
  return (hash + (hash << 15)) >>> 0;
}

const residentOffsets=[[-4,3],[4,2],[-7,-3],[6,-4],[1,6],[-2,-7],[9,5],[-10,4],[-20,13],[22,14]];
function isClubDancer(name){return name.startsWith('s_f_y_stripper_');}
const streetObjects = [
  ['vehicle','asea',-6,1], ['vehicle','blista',6,0], ['vehicle','asea',-9,-7],
  ['vehicle','blista',10,7], ['vehicle','asea',-9,8], ['vehicle','blista',8,-9],
  ['prop','prop_bin_01a',-4,-2], ['prop','prop_bin_01a',4,4],
  ['prop','prop_barrier_work05',-4,6], ['prop','prop_barrier_work05',5,-5],
  ['prop','prop_barrier_work05',-7,-5], ['prop','prop_bin_01a',7,5]
];
const patrolModels=new Map(['police','police2','police3','police4','policeold1','policeold2','sheriff','sheriff2','fbi','fbi2'].map(name=>[modelHash(name),name]));
const patrolLayout=[['vehicle','police',-21,12],['vehicle','police3',21,19],['vehicle','police',1,37]];

export function createArenaScene(call, api, scratch, writeCameraName, floatBits, emit = () => {}, residentCatalog=[]) {
  const street = [], effects = [];
  let includePatrol=false, kylePed=0;
  let kyleBlastUntil=0, nextKyleCheck=0;
  const kyleMotion={samples:0,blastSamples:0,blastFalls:0,blastTilts:0};
  let flight=null, wonderTrack=null, lastFrame=null;
  const motion={airborneSeconds:0,superSpeedPeak:0,ragdollSamples:0,tiltedSamples:0,superSamples:0,wonderSpeedPeak:0};
  const crateHash=modelHash('prop_box_wood02a_pu');
  const palletHash=modelHash('prop_pallet_02a');
  const stallHash=modelHash('prop_fruitstand_01'), basketHash=modelHash('prop_fruit_basket');
  const models=[];
  let residentLayout=[];
  const stations={};
  let sitePlan=null,bestShowdownSite=null;
  const civilians=[];
  const officers=new Map();
  const stacks=[];
  function spawnStacks(center) {
    if(!api.modelLoaded(crateHash)||!api.modelLoaded(palletHash))return;
    for(const [dx,dy] of [[-5,-6],[8,4],[0,11]]){
      const p=place(center,dx,dy);
      if(!p)continue;
      const stack={point:[p.x,p.y,p.z],pieces:[],released:false};
      const tiers=[[0,0,0,palletHash],[-0.62,0,0.2,crateHash],[0.62,0,0.2,crateHash],
        [-0.58,0,1.22,crateHash],[0.58,0,1.22,crateHash],[0,0,2.24,crateHash]];
      const z=p.z-0.48;
      for(const [x,y,h,hash] of tiers){
        const id=int('CREATE_OBJECT_NO_OFFSET',[hash,p.x+x,p.y+y,z+h,0,0,1]);
        if(!id||!api.exists(id))continue;
        const item={id,hash:api.modelOf(id),kind:'prop',stack,upper:h>1,origin:position(id)};
        street.push(item);stack.pieces.push(item);
        call('SET_ENTITY_AS_MISSION_ENTITY',[id,1,1]);
        call('FREEZE_ENTITY_POSITION',[id,1]);
      }
      if(stack.pieces.length)stacks.push(stack);
    }
  }
  let camera=null, subject=null, flightPeak=0, lens=null, framing=null, cameraDistance=0;
  const freeCamera=createFreeCamera();
  let freeShot=null,lastFov=null;
  let lastBattleShot=null, lastCameraCheck=-Infinity;
  let interviewLookAt=0;
  const int = (name,args) => call(name,args).getInt32(0,true);
  const scalar = (name,args) => call(name,args).getFloat32(0,true);
  const vector = (name,args) => {
    const v = call(name,args);
    return [0,8,16].map(off => v.getFloat32(off,true));
  };
  const position = id => vector('GET_ENTITY_COORDS',[id,0]);
  const head = id => {
    const bone = vector('GET_PED_BONE_COORDS',[id,0x796e,0,0,0]);
    const base = position(id);
    return bone.every(Number.isFinite) && distance(bone,base)<(id===kylePed?4.2:2.5) ? bone : [base[0],base[1],base[2]+0.68];
  };
  const distance = (a,b) => Math.hypot(...a.map((n,i)=>n-b[i]));
  const valid = item => api.exists(item.id) && api.modelOf(item.id)===item.hash && api.isMission(item.id);
  const line = (a,b,color) => call('DRAW_LINE',[...a,...b,...color,235]);
  const velocity = (id,x,y,z) => call('SET_ENTITY_VELOCITY',[id,x,y,z]);
  const damage = (ped,amount) => {if(ped!==flight?.ped)call('APPLY_DAMAGE_TO_PED',[ped,amount,0,0]);};
  const knock = (ped,x,y,lift) => {
    if(ped===flight?.ped || ped===kylePed)return;
    call('SET_PED_TO_RAGDOLL',[ped,850,850,0,0,0,0]);
    velocity(ped,x,y,lift);
  };
  const ready=ped=>!['IS_ENTITY_ATTACHED','IS_ENTITY_IN_AIR','IS_PED_RAGDOLL','IS_PED_GETTING_UP'].some(name=>int(name,[ped])) && !int('IS_PED_IN_ANY_VEHICLE',[ped,0]);
  const scenarios={work:'WORLD_HUMAN_CLIPBOARD',shop:'WORLD_HUMAN_WINDOW_SHOP_BROWSE'};
  const routines=createCivilianRoutines({
    position,ready,hour:()=>int('GET_CLOCK_HOURS',[]),supports:kind=>!!stations[kind],
    usable:goal=>!goal.item || (valid(goal.item) && distance(position(goal.item.id),goal.face)<1.75),
    destination:(kind,id,alternate=false)=>{
      const site=stations[kind];
      if(!site)return null;
      const side=(id%2?1:-1)*(alternate?-1:1);
      const lane=Math.floor((id-1)/2)%3;
      const x=kind==='meet'?side*.95:side*(.65+lane*.25);
      const y=kind==='meet'?lane*.8:(alternate?-1:1)*(kind==='shop'?2.0:1.35);
      const p=place(site.point,x,y);
      return p?{point:[p.x,p.y,p.z],face:site.point,item:site.item}:null;
    },
    walk:(ped,p)=>call('TASK_FOLLOW_NAV_MESH_TO_COORD',[ped,...p,1,20000,.5,0,40000]),
    clear:ped=>call('CLEAR_PED_TASKS',[ped]),
    perform:(ped,kind,p)=>{
      const at=position(ped);
      call('SET_ENTITY_HEADING',[ped,-Math.atan2(p[0]-at[0],p[1]-at[1])*180/Math.PI]);
      api.startRoutineScenario(ped,scenarios[kind]);
    },
    performing:(ped,kind)=>api.usingRoutineScenario(ped,scenarios[kind]),
    chat:(ped,other)=>{
      const p=position(ped),q=position(other);
      call('SET_ENTITY_HEADING',[ped,-Math.atan2(q[0]-p[0],q[1]-p[1])*180/Math.PI]);
      call('TASK_CHAT_TO_PED',[ped,other,16,0,0,0,0,0]);
    },
    facing:(ped,other)=>{
      const a=position(ped),b=position(other),f=vector('GET_ENTITY_FORWARD_VECTOR',[ped]);
      return (b[0]-a[0])*f[0]+(b[1]-a[1])*f[1]>.55*Math.hypot(b[0]-a[0],b[1]-a[1]);
    }
  },emit);
  const living=item=>valid(item) && !api.dead(item.id) && api.health(item.id)>0;
  const visible=(eye,point,ped,participants)=>{
    const hit=api.raycast(eye,point,ped,19,true);
    return hit===null || (!hit.unresolved && (participants.includes(hit.entity) || distance(hit.point,point)<0.65));
  };
  let faceNotice=null;
  const exchanges=createFaceExchange({
    living,ready,position,
    visible:(a,b)=>visible(head(a),head(b),a,[b]),
    canWalk:(ped,p,q)=>{
      const floor=ground((p[0]+q[0])/2,(p[1]+q[1])/2,p[2]);
      return floor!==null && Math.abs(floor+.8-(p[2]+q[2])/2)<1 &&
        !api.raycast([p[0],p[1],p[2]+.3],[q[0],q[1],q[2]+.3],ped,19,true);
    },
    prepare:w=>{
      if(w.role==='Officer')officers.get(w.entity.id).target=null;
      else routines.suspend(w,true);
    },
    wait:ped=>call('TASK_STAND_STILL',[ped,3000]),
    walk:(ped,p)=>call('TASK_GO_STRAIGHT_TO_COORD',[ped,...p,1.5,3500,scalar('GET_ENTITY_HEADING',[ped]),.3]),
    turn:(ped,other)=>call('TASK_TURN_PED_TO_FACE_ENTITY',[ped,other,1800]),
    facing:(ped,other)=>{
      const a=position(ped),b=position(other),f=vector('GET_ENTITY_FORWARD_VECTOR',[ped]);
      return (b[0]-a[0])*f[0]+(b[1]-a[1])*f[1]>.8*Math.hypot(b[0]-a[0],b[1]-a[1]);
    },
    look:(ped,other)=>call('TASK_LOOK_AT_ENTITY',[ped,other,1350,0,2]),
    release:w=>{
      call('TASK_CLEAR_LOOK_AT',[w.entity.id]);
      if(w.role==='Civilian')call('TASK_WANDER_STANDARD',[w.entity.id,3,0]);
    }
  },event=>{faceNotice=event;});
  let radioNotice=null;
  const squad=createArenaSquad({
    position,ready,living,exchanges,
    destination:(ped,danger,reserved,side,alternate)=>{
      const at=position(ped), dx=at[0]-danger[0],dy=at[1]-danger[1];
      const angle=Math.atan2(dy,dx);
      for(const turn of (alternate?[-1.25,1.25,0]:[.9,-.9,0,1.5])){
        const a=angle+turn*side, stride=alternate?4.5:5.5;
        const spot=place(at,Math.cos(a)*stride,Math.sin(a)*stride);
        if(!spot || Math.abs(spot.z-at[2])>1.45)continue;
        const p=[spot.x,spot.y,spot.z];
        if(reserved.some(q=>distance(p,q)<3.5))continue;
        const halfway=ground((p[0]+at[0])/2,(p[1]+at[1])/2,at[2]);
        if(halfway===null || Math.abs(halfway+.5-(at[2]+p[2])/2)>1)continue;
        if(api.raycast([at[0],at[1],at[2]+.55],[p[0],p[1],p[2]+.55],ped,19,true))continue;
        return p;
      }
      return null;
    },
    walk:(ped,p)=>{
      const heading=scalar('GET_ENTITY_HEADING',[ped]);
      call('TASK_GO_STRAIGHT_TO_COORD',[ped,...p,2.7,6500,heading,.65]);
      officers.get(ped).target=null;
    },
    stop:ped=>call('CLEAR_PED_TASKS',[ped])
  },event=>{
    if(event.type==='squad_alert')radioNotice=event;
    else emit(event);
  });
  const witnesses=createArenaWitnesses({
    now:()=>int('GET_GAME_TIMER',[]), eye:head,
    forward:ped=>vector('GET_ENTITY_FORWARD_VECTOR',[ped]),
    living,ready,routines,squad,exchanges,visible,
    act:(item,action,p)=>{
      if(action==='flee')call('TASK_SMART_FLEE_COORD',[item.id,...p,45,7000,0,0]);
      else if(action==='watch' || action==='warn')call('TASK_LOOK_AT_COORD',[item.id,...p,1700,0,2]);
      return true;
    },
    resume:item=>call('TASK_WANDER_STANDARD',[item.id,3,0])
  },emit);
  function reportCombat(ev){
    if(ev.type==='officer_throw')witnesses.observe(ev.stage,ev.point,ev.participants);
    if(ev.type==='landing_punch')witnesses.observe(ev.target==='ground'?'landing':'roof',ev.point,ev.participants);
    emit(ev);
  }
  function ground(x,y,z) {
    const slot=scratch()+24;
    call('REQUEST_COLLISION_AT_COORD',[x,y,z]);
    const result=call('GET_GROUND_Z_FOR_3D_COORD',[x,y,z+12,slot,0,0]);
    const height=result.getFloat32(24,true);
    return result.getInt32(0,true) && Number.isFinite(height) && Math.abs(height-z)<8 ? height : null;
  }
  const velocityOf=ped=>vector('GET_ENTITY_VELOCITY',[ped]);
  function movement(hero,name,enemy,travel,rise,animated){
    emit({type:'movement',from:hero.name,move:name,to:enemy.name,metres:Math.round(travel*10)/10,
      rise:Math.round(rise*10)/10,animated});
  }
  const groundMovement=createGroundMovement(api,{
    position,velocity,velocityOf,ground,
    down:ped=>int('IS_PED_RAGDOLL',[ped]) || int('IS_PED_GETTING_UP',[ped]),
    airborne:ped=>int('IS_ENTITY_IN_AIR',[ped]) && scalar('GET_ENTITY_HEIGHT_ABOVE_GROUND',[ped])>1.6,
    shooting:ped=>int('IS_PED_SHOOTING',[ped]),
    face:(ped,dir)=>call('SET_ENTITY_HEADING',[ped,-Math.atan2(dir[0],dir[1])*180/Math.PI]),
    cable:(from,ped)=>line([from[0],from[1],from[2]+0.4],head(ped),[102,118,132])
  },movement);
  function streetCenter(player,attempt,lastSite) {
    const base=position(player);
    const clearForLeap=(x,y,z)=>!includePatrol || attempt>=16 ||
      !api.raycast([x,y,z+2],[x,y,z+35],player,1);
    if(lastSite && attempt%4===2 && Math.hypot(base[0]-lastSite[0],base[1]-lastSite[1])<120){
      const z=ground(...lastSite);
      if(z!==null && clearForLeap(lastSite[0],lastSite[1],z))return [lastSite[0],lastSite[1],z];
    }
    const angle=(attempt%8)*Math.PI/4, radius=(Math.floor(attempt/8)%2)?39:27;
    const seed=vector('GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS',[player,radius*Math.sin(angle),radius*Math.cos(angle),0]);
    const result=call('GET_NTH_CLOSEST_VEHICLE_NODE',[...seed,1,scratch()+8,1,floatBits(3),0]);
    const node=[8,16,24].map(i=>result.getFloat32(i,true));
    const chosen=result.getInt32(0,true) && node.every(Number.isFinite) && distance(node,seed)<40 && distance(node,base)>16 ? node : seed;
    for(const probe of [chosen,seed]){
      const z=ground(...probe);
      if(z!==null && clearForLeap(probe[0],probe[1],z))return [probe[0],probe[1],z];
    }
    return null;
  }
  function neighborhoodCenter(player,attempt,lastSite){
    const street=streetCenter(player,attempt,lastSite);
    if(!street)return null;
    const road=api.roadNode(street);
    if(!road)return street;
    // Probe both verges. Prefer level open ground away from nearby traffic lanes.
    let best=null, score=-1;
    const c=Math.cos(road.heading),s=Math.sin(road.heading);
    for(const across of [16,-16,23,-23]){
      const x=road.coords[0]+c*across,y=road.coords[1]+s*across,z=ground(x,y,street[2]);
      if(z===null || Math.abs(z-street[2])>2.5)continue;
      const eye=[x,y,z+1.1];
      if([[5,0],[-5,0],[0,5],[0,-5],[0,0,5]].some(([dx,dy,dz])=>api.raycast(eye,[x+dx,y+dy,eye[2]+(dz||0)],player,17)))continue;
      let clearance=24;
      for(let n=1;n<=3;n++){
        const lane=api.roadNode(eye,n);
        if(!lane || Math.abs(lane.coords[2]-z)>3)continue;
        const dx=x-lane.coords[0],dy=y-lane.coords[1],a=lane.heading;
        const lateral=Math.abs(dx*Math.cos(a)+dy*Math.sin(a));
        const along=Math.max(0,Math.abs(-dx*Math.sin(a)+dy*Math.cos(a))-10);
        clearance=Math.min(clearance,Math.hypot(lateral,along));
      }
      if(clearance>score){score=clearance;best=[x,y,z];}
    }
    return best || (attempt>=8?street:null);
  }
  function showdownCenter(player,attempt,previous){
    const angle=(attempt%8)*Math.PI/4,radius=[34,64,92][Math.floor(attempt/8)%3];
    const seed=vector('GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS',[player,radius*Math.sin(angle),radius*Math.cos(angle),0]);
    const road=api.roadNode(seed);
    const centers=[seed];
    if(road && distance(road.coords,seed)<40)centers.push(road.coords);
    if(previous && !attempt && distance(previous,seed)<110)centers.unshift(previous);
    for(const candidate of centers){
      const z=ground(...candidate);
      if(z===null)continue;
      const center=[candidate[0],candidate[1],z],eye=[center[0],center[1],z+2.5];
      let clear=0;
      for(let i=0;i<16;i++){
        const direction=i*Math.PI/8;
        const p=place(center,21*Math.cos(direction),21*Math.sin(direction));
        if(p && Math.abs(p.z-z)<2.9 && !api.raycast(eye,[p.x,p.y,p.z+1.8],player,17))clear++;
      }
      if(!bestShowdownSite || clear>bestShowdownSite.clear)bestShowdownSite={clear,center};
      if(clear===16)return center;
    }
    // In dense neighborhoods use the clearest site sampled across all three distances.
    if(attempt>=23 && bestShowdownSite){
      const site=bestShowdownSite.center;bestShowdownSite=null;return site;
    }
    return null;
  }
  function place(center,dx,dy) {
    const x=center[0]+dx, y=center[1]+dy, z=ground(x,y,center[2]);
    return z===null ? null : {x,y,z:z+0.5};
  }
  function stockFruitStand(){
    const site=stations.shop;
    if(!site || !api.modelLoaded(basketHash) || !api.modelLoaded(crateHash))return;
    const [x,y,z]=site.point, top=api.verticalBounds(crateHash)[1], bottom=api.verticalBounds(basketHash)[0];
    function display(hash,p,grounded){
      const id=int('CREATE_OBJECT_NO_OFFSET',[hash,...p,0,0,1]);
      if(!id || !api.exists(id))return null;
      call('SET_ENTITY_AS_MISSION_ENTITY',[id,1,1]);
      if(grounded)call('PLACE_OBJECT_ON_GROUND_PROPERLY',[id]);
      call('FREEZE_ENTITY_POSITION',[id,1]);
      const origin=position(id);
      street.push({kind:'prop',id,hash:api.modelOf(id),origin});
      return origin;
    }
    for(const offset of [-.65,.65]){
      const floor=ground(x+offset,y,z);
      if(floor===null)continue;
      const base=display(crateHash,[x+offset,y,floor+.15],true);
      if(base)display(basketHash,[base[0],base[1],base[2]+top-bottom+.01],false);
    }
  }
  function markKyleBlast(at,radius){
    if(kylePed && api.exists(kylePed) && distance(position(kylePed),at)<=radius){
      kyleBlastUntil=int('GET_GAME_TIMER',[])+1800;
    }
  }
  function blast(at, intensity, radius, nativeExplosion=true) {
    if(nativeExplosion){
      markKyleBlast(at,radius);
      call('ADD_EXPLOSION',[...at,2,intensity,1,0,0.16,0]);
      witnesses.observe('blast',at);
    }
    for(const stack of stacks){
      if(stack.released||distance(stack.point,at)>radius)continue;
      stack.released=true;
      for(const piece of stack.pieces){
        if(!valid(piece))continue;
        call('FREEZE_ENTITY_POSITION',[piece.id,0]);
        call('SET_ENTITY_DYNAMIC',[piece.id,1]);
        call('ACTIVATE_PHYSICS',[piece.id]);
      }
    }
    // The native blast also reaches ordinary streaming traffic and street props.
    for(const item of street) {
      if(!valid(item))continue;
      if(item.stack && !item.stack.released)continue;
      const p=position(item.id), d=distance(p,at);
      if(d>radius)continue;
      const power=1-d/radius, dx=(p[0]-at[0])/Math.max(d,1),dy=(p[1]-at[1])/Math.max(d,1);
      if(item.kind==='vehicle' && !item.wrecked){
        call('SET_VEHICLE_DAMAGE',[item.id,0,0,0.6,550*power,1.6,1]);
        if(power>0.32)call('EXPLODE_VEHICLE',[item.id,1,0]);
      } else if(item.kind==='civilian' && !api.dead(item.id)){
        knock(item.id,dx*12*power,dy*12*power,2+4*power);
        damage(item.id,Math.round(200*power));
      } else if(item.kind==='prop'){
        call('ACTIVATE_PHYSICS',[item.id]);
        velocity(item.id,dx*16*power,dy*16*power,3+6*power);
      }
    }
  }

  function roofPoint(car) {
    if(!api.exists(car.id)||api.modelOf(car.id)!==car.hash||!int('IS_VEHICLE_DRIVEABLE',[car.id,0])||!int('IS_ENTITY_UPRIGHT',[car.id,55]))return null;
    return vector('GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS',[car.id,...car.localRoof]);
  }
  function patrolTarget(ped,at,opponent) {
    const candidates=new Set(street.filter(item=>patrolModels.has(item.hash)).map(item=>item.id));
    candidates.add(int('GET_VEHICLE_PED_IS_IN',[opponent,0]));
    for(const hash of patrolModels.keys())candidates.add(int('GET_CLOSEST_VEHICLE',[...at,75,hash,127]));
    const choices=[];
    for(const id of candidates){
      if(!id||!api.exists(id))continue;
      const hash=api.modelOf(id);
      if(!patrolModels.has(hash)||!int('IS_VEHICLE_DRIVEABLE',[id,0])||!int('IS_ENTITY_UPRIGHT',[id,55]))continue;
      const point=position(id),range=distance(at,point);
      if(range<=75)choices.push({id,hash,point,range});
    }
    for(const {id,hash,point:[x,y,z]} of choices.sort((a,b)=>a.range-b.range)){
      const hit=api.raycast([x,y,z+4],[x,y,z-0.5],ped,2);
      if(hit?.entity===id)return {id,hash,model:patrolModels.get(hash),
        localRoof:vector('GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS',[id,...hit.point])};
    }
    return null;
  }
  const ownedOfficer=f=>api.exists(f.ped) && api.modelOf(f.ped)===f.actualModel && api.isMission(f.ped);
  const attached=(hero,f)=>!!int('IS_ENTITY_ATTACHED_TO_ENTITY',[f.ped,hero.ped]);
  const hulk=createHulkCombat({
    position,velocityOf,attached,owns:ownedOfficer,
    available:f=>ownedOfficer(f) && !api.dead(f.ped) && !int('IS_PED_IN_ANY_VEHICLE',[f.ped,0]),
    torso(id){
      const p=position(id),bone=vector('GET_PED_BONE_COORDS',[id,0x60f0,0,0,0]);
      return distance(bone,p)<2.4?bone:[p[0],p[1],p[2]+.25];
    },
    touching:(a,b)=>!!int('IS_ENTITY_TOUCHING_ENTITY',[a,b]),
    grab(hero,f){
      const hand=int('GET_PED_BONE_INDEX',[hero.ped,0xdead]);
      if(hand<0 || int('IS_ENTITY_ATTACHED',[f.ped]))return false;
      call('ATTACH_ENTITY_TO_ENTITY',[f.ped,hero.ped,hand,0.08,0,-0.12,0,75,90,0,0,0,1,2,1,0]);
      return attached(hero,f);
    },
    drop(hero,f){
      if(ownedOfficer(f) && attached(hero,f))call('DETACH_ENTITY',[f.ped,1,1]);
    },
    launch(f,impulse){
      call('SET_PED_TO_RAGDOLL',[f.ped,1600,1600,0,0,0,0]);
      velocity(f.ped,...impulse);
    },
    patrolTarget,roofPoint,ground,
    clearLeapStep(ped,a,b){
      if(distance(a,b)<.01)return true;
      // Clear the torso and head of the 13-foot rig against map geometry and props.
      return [.15,2.5].every(dz=>!api.raycast([a[0],a[1],a[2]+dz],[b[0],b[1],b[2]+dz],ped,17));
    },
    fist:ped=>vector('GET_PED_BONE_COORDS',[ped,0xdead,0.075,0,0]),
    feetHeight:ped=>Math.min(...[0x3779,0xcc4d].map(bone=>vector('GET_PED_BONE_COORDS',[ped,bone,0,0,0])[2])),
    hold(ped,enabled){
      if(!api.exists(ped))return;
      velocity(ped,0,0,0);
      call('FREEZE_ENTITY_POSITION',[ped,Number(enabled)]);
    },
    punchSurface(ped,car,surface,[x,y]){
      if(Math.hypot(x-surface[0],y-surface[1])>2.4)return null;
      if(car){
        const hit=api.raycast([x,y,surface[2]+2],[x,y,surface[2]-1.2],ped,2);
        return hit?.entity===car.id?hit.point:null;
      }
      const z=ground(x,y,surface[2]);
      return z===null?null:[x,y,z];
    },
    crush(car){
      call('SET_VEHICLE_DAMAGE',[car.id,...car.localRoof,950,1.4,1]);
      call('SET_VEHICLE_ENGINE_HEALTH',[car.id,-1000]);
      markKyleBlast(position(car.id),15);
      call('EXPLODE_VEHICLE',[car.id,1,0]);
    },
    landingPoint(ped,from,target){
      const dx=target[0]-from[0],dy=target[1]-from[1];
      const fraction=Math.min(1,18/Math.max(1,Math.hypot(dx,dy)));
      const end=api.clipSegment(from,[from[0]+dx*fraction,from[1]+dy*fraction,from[2]],ped,17);
      const startGround=ground(...from),endGround=ground(...end);
      if(startGround===null || endGround===null)return null;
      const clearance=Math.min(1.35,Math.max(0.65,from[2]-startGround));
      return [end[0],end[1],endGround+clearance];
    },
    moveTo:(ped,point)=>call('SET_ENTITY_COORDS_NO_OFFSET',[ped,...point,1,1,0]),
    grounded:ped=>!int('IS_ENTITY_IN_AIR',[ped]),
    face:(ped,x,y)=>call('SET_ENTITY_HEADING',[ped,-Math.atan2(x,y)*180/Math.PI]),
    play:api.playFullBody,phase:api.posePhase,stop:api.stopPose,
    speed:ped=>scalar('GET_ENTITY_SPEED',[ped]),report:reportCombat,
    groundStep(ped,at,dir,step){
      const z=ground(...at);
      if(z===null || Math.abs(at[2]-z)>2.6)return at;
      const end=api.clipSegment(at,[at[0]+dir[0]*step,at[1]+dir[1]*step,at[2]],ped,19);
      const floor=ground(...end);
      if(floor===null || Math.abs(floor-z)>0.9)return at;
      call('SET_ENTITY_COORDS_NO_OFFSET',[ped,end[0],end[1],floor+Math.max(.7,at[2]-z),1,1,0]);
      return position(ped);
    },
    clearHit:(ped,from,to)=>!api.raycast(from,to,ped,19),
    drawWave(at,radius){
      let prev=[at[0]+radius,at[1],at[2]];
      for(let i=1;i<=32;i++){
        const angle=i*Math.PI/16,end=[at[0]+Math.cos(angle)*radius,at[1]+Math.sin(angle)*radius,at[2]];
        line(prev,end,[255,167,78]);prev=end;
      }
    },
    strike(at,enemy,amount,force,lift=force*0.32){
      const p=position(enemy.ped),dx=p[0]-at[0],dy=p[1]-at[1],d=Math.max(0.2,Math.hypot(dx,dy));
      if(force || lift)knock(enemy.ped,dx/d*force,dy/d*force,lift);
      damage(enemy.ped,amount);
    },
    shockwave(at,radius){blast(at,1,radius,false);}
  });
  function show(kind,from,to,now,ms) {
    effects.push({kind,from,to,ends:now+ms});
  }
  function unitVector(from,to){
    const delta=to.map((v,i)=>v-from[i]),length=Math.hypot(...delta);
    return length>.001?delta.map(v=>v/length):[0,1,0];
  }
  function superBreath(hero,target,now,alive){
    const origin=head(hero.ped),axis=unitVector(origin,head(target.ped));
    let fightersHit=0,objectsMoved=0,damageDone=0;
    function push(id,p,kind){
      const power=breathStrength(origin,axis,p);
      if(!power || !visible(origin,p,hero.ped,[id]))return false;
      const x=axis[0]*33*power,y=axis[1]*33*power,z=Math.max(4,8+axis[2]*8)*power;
      if(kind==='ped'){
        const before=api.health(id);
        if(id===kylePed)velocity(id,x,y,2);else knock(id,x,y,z);
        damage(id,Math.round(80*power));damageDone+=Math.max(0,before-api.health(id));
      }else{
        call('ACTIVATE_PHYSICS',[id]);velocity(id,x*.7,y*.7,z*.7);objectsMoved++;
      }
      return true;
    }
    for(const f of alive)if(f.team!==hero.team && f.ped!==hero.ped && push(f.ped,head(f.ped),'ped'))fightersHit++;
    for(const item of street){
      if(!valid(item) || item.stack || item.perimeter || item.hash===stallHash || item.hash===crateHash)continue;
      if(item.kind==='civilian' && api.dead(item.id))continue;
      push(item.id,position(item.id),item.kind==='civilian'?'ped':item.kind);
    }
    effects.push({kind:'wind',from:hero.ped,to:target.ped,axis,ends:now+900});
    emit({type:'super_impact',power:'Super breath',to:target.name,fightersHit,objectsMoved,damage:damageDone});
  }
  function usePower(hero,target,index,now,alive) {
    const ped=hero.ped, enemy=target.ped, a=position(ped), b=position(enemy);
    const dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy),x=dx/Math.max(d,0.1),y=dy/Math.max(d,0.1);
    if(!Number.isFinite(d) || (hero.key!=='superman' && d>95))return null;
    if(hero.key==='jackedkyle')return hulk.start(hero,target,index,int('GET_GAME_TIMER',[]),alive);
    const stage=index%3;
    if(hero.key==='superman'){
      const power=index%4;
      if(power===0 || power===3){
        if(!flight)return null;
        const aim=unitVector(a,b),punch=power===3;
        flight.dash={until:now+1750,target:enemy,hit:false,punch,aim,exit:null};
        flight.pullUp=now+2450;
        return punch?'Meteor punch':'Superspeed blitz';
      }
      if(power===1){
        if(distance(a,b)>46)return null;
        if(flight)flight.cast={target:enemy,until:now+750};
        superBreath(hero,target,now,alive);return 'Super breath';
      }
      const origin=head(ped),tip=head(enemy);
      if(!visible(origin,tip,ped,[enemy]))return null;
      const before=api.health(enemy);
      if(flight)flight.cast={target:enemy,until:now+750};
      show('heat',ped,enemy,now,900);damage(enemy,105);blast(b,.65,11);
      emit({type:'super_impact',power:'Heat vision',to:target.name,damage:Math.max(0,before-api.health(enemy))});
      return 'Heat vision';
    }
    if(hero.key==='wonderwoman'){
      if(stage===0){
        show('lasso',ped,enemy,now,1050);knock(enemy,-x*Math.min(22,d*1.4),-y*Math.min(22,d*1.4),2);
        damage(enemy,44);return 'Lasso of Truth';
      }
      if(stage===1){
        show('bracers',ped,enemy,now,750);blast(a,1,21);
        if(d<21){knock(enemy,x*17,y*17,4);damage(enemy,78);}
        return 'Bracelet shockwave';
      }
      groundMovement.suspend(hero,now,850);
      velocity(ped,x*17,y*17,6);show('slam',ped,enemy,now,700);
      return 'Amazon leap and slam';
    }
    if(stage===0){
      show('batarang',ped,enemy,now,550);damage(enemy,34);
      return 'Explosive Batarang';
    }
    if(stage===1){
      groundMovement.suspend(hero,now,600);
      show('grapple',ped,enemy,now,650);velocity(ped,x*Math.min(14,d*2),y*Math.min(14,d*2),2);
      if(d<6)damage(enemy,31);
      return 'Grapnel strike';
    }
    call('ADD_EXPLOSION',[...a,20,0,1,0,0,1]);
    show('smoke',ped,enemy,now,600);damage(enemy,18);
    return 'Smoke bomb';
  }

  function advanceFlight(now,dt,hero,target){
    const a=position(hero.ped);
    if(!flight) flight={ped:hero.ped,start:now,prev:a,sample:now,base:a,heading:0,dash:null,wallCheck:0,wallTop:0,mode:null,pullUp:0,turn:1,nextPose:0};
    const f=flight,b=target?position(target.ped):f.base;
    const air=scalar('GET_ENTITY_HEIGHT_ABOVE_GROUND',[hero.ped]);
    if(Number.isFinite(air)){
      flightPeak=Math.max(flightPeak,air);
      if(air>2)motion.airborneSeconds+=dt;
    }
    if(now-f.sample>=180){
      const elapsed=(now-f.sample)/1000;
      const speed=distance(a,f.prev)/elapsed;
      motion.superSpeedPeak=Math.max(motion.superSpeedPeak,speed);
      motion.superSamples++;
      if(int('IS_PED_RAGDOLL',[hero.ped])||int('IS_PED_GETTING_UP',[hero.ped]))motion.ragdollSamples++;
      if(!int('IS_ENTITY_UPRIGHT',[hero.ped,30]))motion.tiltedSamples++;
      f.prev=a;f.sample=now;
    }
    if(f.dash && (now>f.dash.until || !api.exists(f.dash.target) || api.dead(f.dash.target)))f.dash=null;
    const phase=(now-f.start)/1000*0.72, gap=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const vx=target?velocityOf(target.ped):[0,0,0];
    const focus=leadPoint(b,vx,Math.min(0.7,gap/22));
    const angle=phase*f.turn;
    let mode='Aerial sweep', pace=15;
    let goal=[focus[0]+9*Math.cos(angle),focus[1]+9*Math.sin(angle),focus[2]+6.5+1.5*Math.sin(phase)];
    if(f.dash){
      mode=f.dash.punch?'Meteor dive':'Diving flyby';pace=f.dash.punch?76:105;
      const foe=position(f.dash.target);
      const intercept=leadPoint(foe,velocityOf(f.dash.target),Math.min(.24,distance(a,foe)/pace));
      goal=f.dash.exit || [intercept[0],intercept[1],intercept[2]+.65];
    }else if(f.cast && now<f.cast.until && api.exists(f.cast.target)){
      mode='Power hover';goal=a;
    }else if(target && now<f.pullUp){
      mode='Climbing turn';pace=24;
      goal=[focus[0]+12*Math.cos(angle),focus[1]+12*Math.sin(angle),focus[2]+13];
    }else if(target && gap>18){
      mode='Lead pursuit';pace=30;goal=[focus[0],focus[1],focus[2]+5];
    }
    if(mode!==f.mode || (target?.ped||0)!==f.enemy){
      if(f.mode==='Diving flyby')f.turn*=-1;
      f.mode=mode;f.enemy=target?.ped||0;f.origin=a;f.reported=false;f.poseSeen=false;f.modeAt=now;f.nextPose=now;
    }
    const clip=mode==='Climbing turn'?(f.turn>0?'free_left':'free_right'):'free_forward';
    if(now>=f.nextPose){
      f.poseSeen=api.isPlayingPose(hero.ped,'skydive@freefall',clip);
      if(!f.poseSeen)api.playPose(hero.ped,'skydive@freefall',clip,-1);
      f.nextPose=now+250;
    }
    const travel=distance(a,f.origin);
    if(target && !f.reported && travel>=2 && (f.poseSeen || now-f.modeAt>=400)){
      movement(hero,mode,target,travel,a[2]-f.origin[2],f.poseSeen);f.reported=true;
    }
    const toGoal=goal.map((n,i)=>n-a[i]),length=Math.hypot(...toGoal);
    if(!Number.isFinite(length))return;
    const direction=toGoal.map(n=>n/Math.max(0.001,length));
    if(now>=f.wallCheck){
      const look=a.map((v,i)=>v+direction[i]*Math.min(length,4));
      const free=api.clipSegment(a,look,hero.ped,19);
      if(distance(free,look)>0.5)f.wallTop=now+320;
      f.wallCheck=now+130;
    }
    const step=Math.min(length,pace*dt);
    let next=f.wallTop>now?[a[0],a[1],a[2]+9*dt]:a.map((v,i)=>v+direction[i]*step);
    if(f.dash){
      next=api.clipSegment(a,next,hero.ped,17);
      if(distance(a,next)>.3){
        effects.push({kind:'speed',from:hero.ped,to:hero.ped,a:a.slice(),b:next.slice(),ends:now+210});
      }
    }
    const facePoint=mode==='Power hover'?position(f.cast.target):b;
    const facing=mode==='Aerial sweep' || mode==='Power hover'?[facePoint[0]-a[0],facePoint[1]-a[1]]:direction;
    const wanted=-Math.atan2(facing[0],facing[1])*180/Math.PI;
    const turnDelta=((wanted-f.heading+540)%360+360)%360-180;
    f.heading+=turnDelta*(1-Math.exp(-dt*11));
    call('SET_ENTITY_COORDS_NO_OFFSET',[hero.ped,...next,1,1,1]);
    call('SET_ENTITY_ROTATION',[hero.ped,0,0,f.heading,2,1]);
    if(f.dash && !f.dash.hit){
      const dash=f.dash,foe=position(dash.target);foe[2]+=.65;
      if(sweptDistance(a,next,foe)<=3 && visible(next,foe,hero.ped,[dash.target])){
        const before=api.health(dash.target),force=dash.punch?30:17;
        const axis=dash.aim;
        knock(dash.target,axis[0]*force,axis[1]*force,dash.punch?9:4);
        damage(dash.target,dash.punch?165:100);
        if(dash.punch)blast(foe,.65,10,false);
        dash.hit=true;dash.exit=next.map((v,i)=>v+axis[i]*(i===2?0:13)+(i===2?5:0));
        emit({type:'super_impact',power:dash.punch?'Meteor punch':'Superspeed blitz',ped:dash.target,
          damage:Math.max(0,before-api.health(dash.target))});
      }
    }
  }

  function sampleAmazon(now,ped){
    const p=position(ped);
    if(!wonderTrack)wonderTrack={sample:now,prev:p};
    if(now-wonderTrack.sample>=180){
      const travel=Math.hypot(p[0]-wonderTrack.prev[0],p[1]-wonderTrack.prev[1]);
      motion.wonderSpeedPeak=Math.max(motion.wonderSpeedPeak,travel*1000/(now-wonderTrack.sample));
      wonderTrack={sample:now,prev:p};
    }
  }

  let nextFightObservation=0;
  function frame(now,alive) {
    const dt=lastFrame===null?0.016:Math.min(0.1,Math.max(0,(now-lastFrame)/1000));
    lastFrame=now;
    const ids=new Set(alive.map(f=>f.ped));
    if(now>=nextFightObservation){
      nextFightObservation=now+680;
      const shooter=alive.find(f=>int('IS_PED_SHOOTING',[f.ped]));
      if(shooter)witnesses.observe('gunfire',head(shooter.ped),[shooter.ped]);
      else {
        const brawler=alive.find(f=>int('IS_PED_IN_MELEE_COMBAT',[f.ped]));
        if(brawler)witnesses.observe('fight',head(brawler.ped),[brawler.ped]);
      }
    }
    if(kylePed && ids.has(kylePed) && now>=nextKyleCheck){
      nextKyleCheck=now+120;
      if(int('CAN_PED_RAGDOLL',[kylePed]))api.protectKyle(kylePed);
      kyleMotion.samples++;
      const t=int('GET_GAME_TIMER',[]);
      if(kyleBlastUntil>0 && t<=kyleBlastUntil){
        kyleMotion.blastSamples++;
        if(int('IS_PED_RAGDOLL',[kylePed]) || int('IS_PED_GETTING_UP',[kylePed]))kyleMotion.blastFalls++;
        if(!int('IS_ENTITY_UPRIGHT',[kylePed,40]))kyleMotion.blastTilts++;
      }
    }
    if(hulk.busy() || alive.some(f=>f.key==='jackedkyle'))hulk.tick(int('GET_GAME_TIMER',[]),alive);
    for(const f of alive){
      if(f.team==='Police' || f.key==='jackedkyle')continue;
      const target=alive.find(other=>other.ped===f.target);
      if(f.key==='superman')advanceFlight(now,dt,f,target);
      else {
        if(f.key==='wonderwoman')sampleAmazon(now,f.ped);
        groundMovement.tick(now,f,target);
      }
    }
    for(let i=effects.length-1;i>=0;i--){
      const e=effects[i];
      if(e.kind==='speed'){
        if(now>=e.ends){effects.splice(i,1);continue;}
        for(const dz of [.1,.44])line([e.a[0],e.a[1],e.a[2]+dz],[e.b[0],e.b[1],e.b[2]+dz],[135,206,255]);
        continue;
      }
      if(e.kind==='wind'){
        if(now>=e.ends || !ids.has(e.from)){effects.splice(i,1);continue;}
        const mouth=head(e.from),v=e.axis,h=Math.hypot(v[0],v[1]);
        const side=h>.01?[-v[1]/h,v[0]/h,0]:[1,0,0];
        const up=[v[1]*side[2]-v[2]*side[1],v[2]*side[0]-v[0]*side[2],v[0]*side[1]-v[1]*side[0]];
        const extent=Math.min(38,4+(900-e.ends+now)*.10);
        for(let strand=0;strand<5;strand++){
          let prior=mouth;
          for(let j=1;j<=6;j++){
            const along=extent*j/6,angle=strand*1.257+j*.65+now*.008,r=.08+along*.13;
            const point=mouth.map((n,k)=>n+v[k]*along+r*(side[k]*Math.cos(angle)+up[k]*Math.sin(angle)));
            line(prior,point,[165,224,245]);prior=point;
          }
        }
        continue;
      }
      if(!ids.has(e.from)||!ids.has(e.to)){effects.splice(i,1);continue;}
      const a=head(e.from),b=position(e.to);b[2]+=0.3;
      if(now>=e.ends){
        if(e.kind==='batarang')blast(b,0.55,12);
        if(e.kind==='slam'){const landing=position(e.from);blast(landing,1,16);if(distance(landing,b)<12)damage(e.to,66);}
        effects.splice(i,1);continue;
      }
      if(e.kind==='heat'){
        for(const offset of [-0.04,0.04])line([a[0]+offset,a[1],a[2]],b,[255,35,12]);
        call('DRAW_LIGHT_WITH_RANGE',[...b,255,50,12,5,4]);
      } else if(e.kind==='grapple'||e.kind==='lasso'||e.kind==='batarang'){
        const mid=a.map((n,i)=>(n+b[i])/2);mid[2]-=e.kind==='lasso'?0.38:0;
        const color=e.kind==='lasso'?[255,209,38]:e.kind==='grapple'?[160,170,185]:[255,120,35];
        line(a,mid,color);line(mid,b,color);
        if(e.kind==='lasso')call('DRAW_LIGHT_WITH_RANGE',[...mid,255,174,28,3,2]);
      } else if(e.kind==='bracers'){
        const r=1+14*(1-(e.ends-now)/750);
        let prev=[a[0]+r,a[1],a[2]-0.7];
        for(let j=1;j<=20;j++){const angle=j*Math.PI/10,p=[a[0]+Math.cos(angle)*r,a[1]+Math.sin(angle)*r,a[2]-0.7];line(prev,p,[250,210,134]);prev=p;}
      }
    }
  }

  function ensureCamera() {
    if(camera!==null && int('DOES_CAM_EXIST',[camera]))return;
    camera=int('CREATE_CAM',[writeCameraName(),0]);
    if(!int('DOES_CAM_EXIST',[camera])){camera=null;throw Error('GrandV refused the spectator camera');}
    call('SET_CAM_NEAR_CLIP',[camera,0.12]);
    subject=null;lens=null;framing=null;lastCameraCheck=-Infinity;
  }
  function renderView(at,look,range,now,manual=null) {
    const delta=look.map((n,i)=>n-at[i]);
    const pitch=Math.atan2(delta[2],Math.max(0.001,Math.hypot(delta[0],delta[1])))*180/Math.PI;
    call('SET_CAM_COORD',[camera,...at]);
    call('SET_CAM_ROT',[camera,pitch,manual?.roll||0,-Math.atan2(delta[0],delta[1])*180/Math.PI,2]);
    const fov=manual?.fov ?? (range==='interview'?46:range===0?82:64);
    if(framing!==range || lastFov!==fov)call('SET_CAM_FOV',[camera,fov]);
    lastFov=fov;
    framing=range;
    if(now-lastCameraCheck>=100){
      lastCameraCheck=now;
      if(int('GET_RENDERING_CAM',[])!==camera || !int('IS_CAM_ACTIVE',[camera])){
        call('SET_CAM_ACTIVE',[camera,1]);
        call('RENDER_SCRIPT_CAMS',[1,0,0,1,0,0]);
      }
    }
  }
  function holdBattlefield(center,range,now) {
    ensureCamera();
    // Keep the last combat composition, even after the subject disappears.
    // A new angle on victory can point at the player or into nearby scenery.
    if(lastBattleShot && lastBattleShot.range===range){
      const {at,look,actualDistance}=lastBattleShot;
      renderView(at,look,range,now);cameraDistance=actualDistance;
    }else{
      const look=lastBattleShot?.look||[center[0],center[1],center[2]+1.5];
      const reach=Math.max(12,range);
      const options=[[-0.65,-1],[1,-0.65],[0.65,1],[-1,0.65],[0,0]];
      let at=look, best=0;
      for(const [x,y] of options){
        const candidate=api.clipSegment(look,[look[0]+reach*x,look[1]+reach*y,look[2]+reach*0.65],0);
        const clearance=distance(candidate,look);
        if(clearance>best){at=candidate;best=clearance;}
        if(best>=reach)break;
      }
      if(best<1 && lastBattleShot){at=lastBattleShot.at;best=distance(at,look);}
      renderView(at,look,range===0?12:range,now);cameraDistance=best;
    }
    subject=null;lens=null;
  }
  function follow(f,enemy,range,now) {
    ensureCamera();
    const jump=f.key==='jackedkyle' && hulk.jumpView();
    const throwTarget=f.key==='jackedkyle' && hulk.throwAim();
    if(throwTarget && ownedOfficer(throwTarget))enemy=throwTarget;
    const eye=head(f.ped), aim=jump?.surface || (enemy?head(enemy.ped):null);
    const forward=vector('GET_ENTITY_FORWARD_VECTOR',[f.ped]);
    const dir=aim?aim.map((v,i)=>v-eye[i]):forward;
    const gap=Math.hypot(dir[0],dir[1]);
    const dx=gap>0.35?dir[0]/gap:forward[0],dy=gap>0.35?dir[1]/gap:forward[1];
    const focus=aim?eye.map((n,i)=>n+dir[i]*(jump?0.15:0.4)):eye.map((n,i)=>n+forward[i]*2);
    let at,look;
    if(range===0){
      at=[eye[0]+0.31*dx,eye[1]+0.31*dy,eye[2]+0.06];
      look=aim||focus;lens=null;
    }else{
      const reach=range+Math.min(6,gap*0.15);
      let desired=[eye[0]-dx*reach-dy*reach*0.27,eye[1]-dy*reach+dx*reach*0.27,eye[2]+range*0.38];
      if(jump){
        const vx=aim[0]-jump.from[0],vy=aim[1]-jump.from[1],len=Math.hypot(vx,vy);
        const side=len>1?[-vy/len,vx/len]:[0,1];
        const altitude=Math.max(0,eye[2]-aim[2]);
        const back=range+Math.min(8,len*0.12)+altitude*0.18;
        desired=[focus[0]+side[0]*back,focus[1]+side[1]*back,focus[2]+back*0.32];
      }
      // Ease ordinary tracking, but cut directly on subject changes or lens changes.
      const cut=!lens||subject!==f.ped||framing!==range;
      const mix=cut?1:1-Math.exp(-Math.min(150,now-lens.time)/130);
      const candidate=cut?desired:lens.at.map((v,i)=>v+(desired[i]-v)*mix);
      at=api.clipSegment(eye,candidate,f.ped);
      look=cut?focus:lens.look.map((v,i)=>v+(focus[i]-v)*mix);
      lens={at,look,time:now};
    }
    renderView(at,look,range,now);
    subject=f.ped;cameraDistance=distance(at,eye);
    if(distance(at,look)>0.5 && (range===0 || cameraDistance>=2)){
      lastBattleShot={at,look,range,actualDistance:cameraDistance};
    }
  }
  function endCamera(){
    if(camera!==null){
      if(int('DOES_CAM_EXIST',[camera])){
        call('RENDER_SCRIPT_CAMS',[0,0,0,1,0,0]);call('SET_CAM_ACTIVE',[camera,0]);call('DESTROY_CAM',[camera,0]);
      }
      camera=null;subject=null;lens=null;framing=null;cameraDistance=0;
      freeCamera.leave();freeShot=null;
    }
  }
  return {
    models,streetCenter,neighborhoodCenter,showdownCenter,place,usePower,frame,follow,holdBattlefield,
    locationOf:position,
    seesManhuntPoint(observer,point,subjects){
      const eye=head(observer), target=[point[0],point[1],point[2]+.65];
      const gap=distance(eye,target);
      if(gap>50)return false;
      const ahead=vector('GET_ENTITY_FORWARD_VECTOR',[observer]);
      if(gap>7 && ahead[0]*(target[0]-eye[0])+ahead[1]*(target[1]-eye[1])<0)return false;
      return visible(eye,target,observer,subjects);
    },
    kyleBusy:hulk.busy,
    officerBusy:ped=>squad.owns(ped) || exchanges.owns(ped) || !ready(ped),
    initRoundActors(fighters){
      kylePed=fighters.find(f=>f.key==='jackedkyle')?.ped||0;
      civilians.push(...street.filter(item=>item.kind==='civilian'));
      civilians.forEach((item,i)=>witnesses.add(item,'Civilian','Bystander '+(i+1)));
      for(const f of fighters.filter(f=>f.team==='Police'))this.addOfficer(f);
    },
    addOfficer(f){
      officers.set(f.ped,f);
      witnesses.add({id:f.ped,hash:f.actualModel},'Officer',f.name);
    },
    observeFight(f){witnesses.observe('fight',head(f.ped),[f.ped]);},
    tickWitnesses(fighting,reply){
      witnesses.tick(int('GET_GAME_TIMER',[]),fighting,reply);
      // Make the recipient's new memory available to interviews before showing the call.
      if(faceNotice){emit(faceNotice);faceNotice=null;}
      if(radioNotice){emit(radioNotice);radioNotice=null;}
    },
    nearestOpponent(hero,enemies){
      const at=position(hero.ped);
      return enemies.reduce((best,f)=>{
        const gap=distance(at,position(f.ped));
        return gap<best.gap?{fighter:f,gap}:best;
      },{fighter:null,gap:Infinity}).fighter;
    },
    celebrate(hero){hulk.clear();if(hero?.key==='jackedkyle')api.playFullBody(hero.ped,hulkDictionary,'kyle_flex',4500);},
    preloadMovement(roster,police){
      const dancers=residentCatalog.filter(isClubDancer);
      const neighbors=residentCatalog.filter(name=>!isClubDancer(name));
      residentLayout=[];
      for(const pool of [dancers,neighbors]){
        while(pool.length && residentLayout.length<residentOffsets.length){
          const index=Math.floor(Math.random()*pool.length),name=pool[index];
          pool[index]=pool[pool.length-1];pool.pop();
          if(api.pedModelAvailable(modelHash(name))){
            residentLayout.push(['civilian',name,...residentOffsets[residentLayout.length]]);
          }
        }
      }
      if(!residentLayout.length)throw Error('No neighborhood pedestrian models were found in the installed assets.');
      const layout=roster.length?[...residentLayout,...streetObjects]:residentLayout;
      models.splice(0,models.length,...new Set([...layout.map(row=>modelHash(row[1])),crateHash,stallHash,basketHash]));
      if(roster.length)models.push(palletHash);
      const keys=new Set(roster.map(f=>f.key));
      includePatrol=police && keys.has('jackedkyle');
      if(includePatrol)models.push(...new Set(patrolLayout.map(row=>modelHash(row[1]))));
      if(keys.has('jackedkyle'))api.requestPose(hulkDictionary);
      if(keys.has('batman'))api.requestPose('move_strafe@roll');
      if(keys.has('batman')||keys.has('wonderwoman')){
        api.requestPose('move_jump');api.requestPose('melee@unarmed@streamed_core');
      }
      if(keys.has('wonderwoman'))api.requestPose('move_f@multiplayer');
      if(keys.has('superman'))api.requestPose('skydive@freefall');
    },
    freeView(center,input,now){
      ensureCamera();
      const shot=freeCamera.frame(center,lastBattleShot,input,now,(a,b)=>api.clipSegment(a,b,0,17));
      renderView(shot.at,shot.look,'free',now,shot);
      lastBattleShot={at:shot.at,look:shot.look,range:'free',actualDistance:0};
      freeShot={at:shot.at.map(v=>+v.toFixed(2)),look:shot.look.map(v=>+v.toFixed(2)),fov:shot.fov,roll:+shot.roll.toFixed(1)};
      lens=null;subject=null;cameraDistance=distance(shot.at,center);
    },
    leaveFreeView(){freeCamera.leave();freeShot=null;},
    cameraInfo(){return {handle:camera,...(freeShot?{free:freeShot}:{}),actualDistance:Math.round(cameraDistance*10)/10,rendering:camera!==null && int('GET_RENDERING_CAM',[])===camera,gameplay:!!int('IS_GAMEPLAY_CAM_RENDERING',[])};},
    faceWitness(id,now){
      const w=witnesses.byId(id);
      if(!w?.available || !living(w.entity))return null;
      const ped=w.entity.id,eye=head(ped), f=vector('GET_ENTITY_FORWARD_VECTOR',[ped]);
      const yaw=Math.atan2(f[1],f[0]);
      let at;
      for(const turn of [0,.52,-.52]){
        const desired=[eye[0]+1.55*Math.cos(yaw+turn),eye[1]+1.55*Math.sin(yaw+turn),eye[2]+.04];
        const candidate=api.clipSegment(eye,desired,ped,19);
        if(distance(eye,candidate)>.75){at=candidate;break;}
      }
      if(!at)return null;
      ensureCamera();
      if(now>=interviewLookAt && !w.action && w.role==='Civilian' && w.routine!=='meet_active' && ready(ped)){
        call('TASK_LOOK_AT_COORD',[ped,...at,650,0,2]);
        interviewLookAt=now+650;
      }
      renderView(at,[eye[0],eye[1],eye[2]-.10],'interview',now);
      lens=null;subject=ped;cameraDistance=distance(eye,at);
      return w.label;
    },
    followResident(id,range,now){
      const item=civilians[id-1];
      const living=c=>c && valid(c) && !api.dead(c.id);
      const target=living(item)?item:civilians.find(living);
      if(!target)return false;
      follow({ped:target.id,key:'civilian'},null,range,now);
      return true;
    },
    planRoutineSites(center){
      const chosen=[];
      function site(dx,dy){
        for(const [x,y] of [[dx,dy],[dy,-dx],[-dx,-dy],[-dy,dx],[dx*.6,dy*.6],[dy*.6,-dx*.6],[-dx*.6,-dy*.6],[-dy*.6,dx*.6]]){
          const p=place(center,x,y);
          if(!p || Math.abs(p.z-.5-center[2])>1.75 || chosen.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<4.5))continue;
          const near=place([p.x,p.y,p.z],1,1.8);
          if(!near || Math.abs(near.z-p.z)>.9 || api.raycast([p.x,p.y,p.z],[p.x,p.y,p.z+2.5],0,17))continue;
          chosen.push(p);return p;
        }
        return null;
      }
      sitePlan={work:site(-7,6),shop:site(7,6),meet:site(-3,-7)};
      return Object.values(sitePlan).every(Boolean);
    },
    spawnStreet(center,peaceful=false,showdown=false){
      let layout=peaceful?residentLayout:[...residentLayout,...streetObjects];
      if(showdown){
        const circle=(radius,i,n)=>[radius*Math.cos(i*2*Math.PI/n),radius*Math.sin(i*2*Math.PI/n)];
        const spectators=residentLayout.map(([kind,name],i)=>[kind,name,...circle(26,i,residentLayout.length)]);
        const perimeter=Array.from({length:16},(_,i)=>['prop','prop_barrier_work05',...circle(21,i,16),i*360/16+90]);
        layout=[...spectators,...perimeter];
      }
      const visits=[];
      for(const [kind,name] of [['work','prop_box_wood02a_pu'],['shop','prop_fruitstand_01']]){
        const p=sitePlan?.[kind];
        if(p)visits.push(['prop',name,p.x-center[0],p.y-center[1]]);
      }
      for(const [kind,name,x,y,heading] of [...layout,...(includePatrol?patrolLayout:[]),...visits]){
        const hash=modelHash(name);
        let p=place(center,x,y);
        if(showdown && (heading!==undefined || kind==='civilian')){
          const nearFloor=point=>point && Math.abs(point.z-.5-center[2])<=3.5;
          if(!nearFloor(p)){
            p=null;
            for(const scale of [.9,1.1,.8]){
              const alternate=place(center,x*scale,y*scale);
              if(nearFloor(alternate)){p=alternate;break;}
            }
          }
        }
        if(patrolModels.has(hash)){
          const seed=[center[0]+x,center[1]+y,center[2]];
          for(let n=1;n<=4;n++){
            const result=call('GET_NTH_CLOSEST_VEHICLE_NODE',[...seed,n,scratch()+8,1,floatBits(3),0]);
            const q=[8,16,24].map(i=>result.getFloat32(i,true));
            if(!result.getInt32(0,true)||!q.every(Number.isFinite)||distance(q,center)>65)continue;
            if(street.some(item=>item.kind==='vehicle' && distance(item.origin,q)<6))continue;
            const z=ground(...q);
            if(z!==null){p={x:q[0],y:q[1],z:z+0.5};break;}
          }
        }
        if(!api.modelLoaded(hash)||!p)continue;
        const coords=[p.x,p.y,p.z];
        const id=kind==='civilian'?api.spawn(hash,p):kind==='vehicle'?int('CREATE_VEHICLE',[hash,...coords,80,0,0,0]):int('CREATE_OBJECT',[hash,...coords,0,0,1]);
        if(!id||!api.exists(id))continue;
        const item={kind,id,hash:api.modelOf(id),origin:coords};
        if(heading!==undefined){
          call('SET_ENTITY_HEADING',[id,heading]);item.perimeter=true;
        }
        item.initialHP = api.health(id);
        street.push(item);
        call('SET_ENTITY_AS_MISSION_ENTITY',[id,1,1]);
        if(kind==='civilian'){
          if(item.hash===hash && isClubDancer(name))item.occupation='Club dancer';
          call('SET_PED_RANDOM_COMPONENT_VARIATION',[id,0]);
          call('TASK_WANDER_STANDARD',[id,3,0]);
        }
        if(kind==='vehicle')call('SET_VEHICLE_ON_GROUND_PROPERLY',[id,5]);
        if(patrolModels.has(item.hash))call('SET_VEHICLE_SIREN',[id,1]);
        if(kind==='prop'){
          call('PLACE_OBJECT_ON_GROUND_PROPERLY',[id]);item.origin=position(id);
          const site=hash===stallHash?'shop':hash===crateHash?'work':null;
          if(site){call('FREEZE_ENTITY_POSITION',[id,1]);stations[site]={item,point:item.origin};}
          else call('SET_ENTITY_DYNAMIC',[id,1]);
        }
      }
      stockFruitStand();
      const meeting=sitePlan?.meet;
      if(meeting)stations.meet={point:[meeting.x,meeting.y,meeting.z]};
      if(!peaceful && !showdown)spawnStacks(center);
      return street.reduce((counts,item)=>{
        counts[item.kind]++;
        if(item.kind==='civilian')counts.civilianModels.push(item.hash);
        return counts;
      },{civilian:0,vehicle:0,prop:0,stacks:stacks.length,perimeter:street.filter(item=>item.perimeter).length,civilianModels:[]});
    },
    totals(){
      for(const item of street){
        if(!valid(item))continue;
        if(item.kind==='civilian'){
          item.killed ||= !!int('IS_ENTITY_DEAD',[item.id,0])||api.health(item.id)<=0;
          item.injured ||= api.health(item.id)<item.initialHP;
        } else if(item.kind==='vehicle') {
          item.wrecked ||= !!int('IS_ENTITY_DEAD',[item.id,0])||scalar('GET_VEHICLE_ENGINE_HEALTH',[item.id])<=-400;
        } else {
          item.moved ||= distance(position(item.id),item.origin)>2;
        }
      }
      const collapsed=stacks.filter(stack=>stack.released && stack.pieces.some(p=>p.upper && p.moved)).length;
      return {collapsed,...(kylePed?{kyleMotion:{...kyleMotion}}:{}),cameraDistance:Math.round(cameraDistance*10)/10,airborneSeconds:Math.round(motion.airborneSeconds),
        superSpeedPeak:Math.round(motion.superSpeedPeak*10)/10,wonderSpeedPeak:Math.round(motion.wonderSpeedPeak*10)/10,
        superSamples:motion.superSamples,ragdollSamples:motion.ragdollSamples,tiltedSamples:motion.tiltedSamples,killed:street.filter(i=>i.killed).length,injured:street.filter(i=>i.injured&&!i.killed).length,
        wrecks:street.filter(i=>i.wrecked).length,debris:street.filter(i=>i.moved).length,flightPeak:Math.round(flightPeak*10)/10};
    },
    close(){
      hulk.clear();endCamera();api.releasePoses();effects.length=0;
      flight=null;wonderTrack=null;
      const failed=[];
      // Release scenario props and both ends of social tasks before deleting either resident.
      for(const ped of civilians){
        if(valid(ped) && !api.dead(ped.id))call('CLEAR_PED_TASKS_IMMEDIATELY',[ped.id]);
      }
      for(const item of [...street]){
        if(valid(item)){
          api.removeEntity(item.id,item.kind==='vehicle'?'DELETE_VEHICLE':item.kind==='prop'?'DELETE_OBJECT':'DELETE_PED');
          if(api.exists(item.id)){failed.push(item.id);continue;}
        }
        street.splice(street.indexOf(item),1);
      }
      if(failed.length)throw Error('Street cleanup incomplete: '+failed.join(', '));
    }
  };
}
