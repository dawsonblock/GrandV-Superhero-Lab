import test from 'node:test';
import assert from 'node:assert/strict';
import {createFreeCamera} from './arena_free_camera.mjs';
import {sweptDistance,breathStrength} from './arena_superman.mjs';

test('a fast dive can strike between frames without hitting beyond either endpoint',()=>{
  assert.equal(sweptDistance([0,0,10],[12,0,1],[8,0,4]),0);
  assert.equal(sweptDistance([0,0,5],[21,0,5],[12,4,5]),4);
  assert.equal(sweptDistance([2,0,0],[9,0,0],[14,0,0]),5);
  assert.equal(sweptDistance([2,0,0],[2,0,0],[2,0,3]),3);
});

test('super breath weakens with depth and excludes enemies outside its 3D cone',()=>{
  const strength=point=>breathStrength([0,0,10],[0,1,0],point);
  assert.ok(strength([0,10,10])>strength([7,38,10]));
  assert.ok(strength([7,38,10])>0);
  for(const point of [[0,-1,10],[0,47,10],[0,2,14],[22,35,10]])assert.equal(strength(point),0);
});

test('free camera translates, rotates, rolls, zooms, holds still, clips movement and recenters',()=>{
  const cam=createFreeCamera(),center=[5,7,2],clip=(_,to)=>to;
  const start=cam.frame(center,null,{},0,clip);
  const moved=cam.frame(center,null,{keys:1|16|2048,dx:35,dy:18,zoom:-6},100,clip);
  assert.notDeepEqual(moved.at,start.at);
  assert.notDeepEqual(moved.look,start.look);
  assert.ok(moved.roll>0);
  assert.equal(moved.fov,58);
  assert.deepEqual(cam.frame([20,40,2],null,{},500,clip),moved);
  const blocked=cam.frame(center,null,{keys:1},600,from=>from);
  assert.deepEqual(blocked.at,moved.at);
  assert.deepEqual(cam.frame(center,null,{reset:true},700,clip),start);
  cam.leave();
  const lastShot={at:[1,2,3],look:[1,17,3]};
  const reentry=cam.frame(center,lastShot,{},2000,clip);
  assert.deepEqual(reentry.at,lastShot.at);assert.deepEqual(reentry.look,lastShot.look);
});
