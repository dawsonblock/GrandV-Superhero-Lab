import test from 'node:test';
import assert from 'node:assert/strict';
import {createArenaScene,modelHash} from './arena_scene.mjs';

test('Daily life preloads each selected resident once and skips unavailable models',()=>{
  const catalog=Array.from({length:14},(_,i)=>'ped_'+i);
  const available=new Set(catalog.slice(2).map(modelHash));
  const api={pedModelAvailable:hash=>available.has(hash)};
  const scene=createArenaScene(()=>{},api,()=>32,()=>160,()=>0,()=>{},catalog);
  scene.preloadMovement([],false);
  const residents=scene.models.filter(hash=>available.has(hash));
  assert.equal(residents.length,10);
  assert.equal(new Set(residents).size,10);
  assert.deepEqual(scene.models.filter(hash=>!available.has(hash)),[
    'prop_box_wood02a_pu','prop_fruitstand_01','prop_fruit_basket'
  ].map(modelHash));
  assert.ok(!scene.models.includes(modelHash(catalog[0])));
});

test('Daily life and arena crowds reserve places for installed club dancers',()=>{
  const dancers=['s_f_y_stripper_01','s_f_y_stripper_02'];
  const neighbors=Array.from({length:12},(_,i)=>'neighbor_'+i);
  const catalog=[...neighbors,...dancers];
  for(const roster of [[],[{key:'other'}]]){
    for(const installed of [dancers,dancers.slice(1),[]]){
      const available=new Set([...neighbors,...installed].map(modelHash));
      const scene=createArenaScene(()=>{},{pedModelAvailable:h=>available.has(h)},()=>32,()=>160,()=>0,()=>{},catalog);
      scene.preloadMovement(roster,false);
      const crowd=scene.models.filter(hash=>available.has(hash));
      assert.equal(crowd.length,10);
      assert.equal(new Set(crowd).size,10);
      for(const name of dancers)assert.equal(scene.models.includes(modelHash(name)),installed.includes(name));
    }
  }
});
