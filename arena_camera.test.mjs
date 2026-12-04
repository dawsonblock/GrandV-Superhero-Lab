import test from 'node:test';
import assert from 'node:assert/strict';
import {createArenaScene} from './arena_scene.mjs';

test('battle camera reclaims rendering, replaces a lost handle, and releases on stop',()=>{
  let render=-1, handle=0, active=false, restores=0, lastAt;
  const cameras=new Set();
  function call(name,args){
    const out=new DataView(new ArrayBuffer(32));
    let n=0;
    switch(name){
      case 'CREATE_CAM': n=++handle;cameras.add(n);break;
      case 'DOES_CAM_EXIST': n=cameras.has(args[0]);break;
      case 'DESTROY_CAM': cameras.delete(args[0]);break;
      case 'GET_RENDERING_CAM': n=render;break;
      case 'IS_GAMEPLAY_CAM_RENDERING': n=render===-1;break;
      case 'IS_CAM_ACTIVE': n=active;break;
      case 'SET_CAM_ACTIVE': active=!!args[1];break;
      case 'RENDER_SCRIPT_CAMS': render=args[0]?handle:-1;if(!args[0])restores++;break;
      case 'SET_CAM_COORD': lastAt=args.slice(1);break;
      case 'GET_ENTITY_COORDS': case 'GET_PED_BONE_COORDS': {
        [10*args[0],5,4].forEach((v,i)=>out.setFloat32(i*8,v,true));return out;
      }
    }
    out.setInt32(0,Number(n),true);return out;
  }
  const api={clipSegment:(_,to)=>to,releasePoses(){}};
  const scene=createArenaScene(call,api,()=>32,()=>160,()=>0);
  scene.follow({ped:1},{ped:2},20,0);
  assert.equal(render,1);
  render=-1;scene.follow({ped:1},{ped:2},20,150);
  assert.equal(render,1);
  const combatShot=lastAt;scene.holdBattlefield([800,800,50],20,300);
  assert.deepEqual(lastAt,combatShot,'keep the last battle composition after victory');
  assert.ok(lastAt[0]<100,'hold frames the last exchange, even far from spawn');
  const lastShot=lastAt;
  cameras.delete(handle);render=-1;active=false;
  scene.holdBattlefield([800,800,50],20,60000);
  assert.equal(render,2);assert.deepEqual(lastAt,lastShot);
  assert.equal(restores,0);scene.close();
  assert.equal(restores,1);assert.equal(cameras.size,0);assert.equal(scene.cameraInfo().gameplay,true);
});
