import test from 'node:test';
import assert from 'node:assert/strict';
import {createArenaLighting} from './native_adapter.mjs';
import {modelHash} from './arena_scene.mjs';

function world(existingGrade=-1){
  const memory=new WebAssembly.Memory({initial:1});
  const m=new DataView(memory.buffer);
  const w={clock:23*3600+59*60,weather:[modelHash('CLEARING'),modelHash('FOGGY'),0.25],grade:existingGrade,calls:[]};
  function native(name,args){
    w.calls.push(name);
    let result=0;
    switch(name){
      case 'GET_CURR_WEATHER_STATE':
        m.setUint32(args[0],w.weather[0],true);m.setUint32(args[1],w.weather[1],true);
        m.setFloat32(args[2],w.weather[2],true);break;
      case 'SET_CURR_WEATHER_STATE': w.weather=args.slice();break;
      case 'GET_CLOCK_HOURS': result=Math.floor(w.clock/3600);break;
      case 'GET_CLOCK_MINUTES': result=Math.floor(w.clock/60)%60;break;
      case 'GET_CLOCK_SECONDS': result=w.clock%60;break;
      case 'SET_CLOCK_TIME': w.clock=args[0]*3600+args[1]*60+args[2];break;
      case 'GET_TIMECYCLE_MODIFIER_INDEX': result=w.grade;break;
      case 'SET_TIMECYCLE_MODIFIER': w.grade=27;break;
      case 'CLEAR_TIMECYCLE_MODIFIER': w.grade=-1;break;
    }
    m.setInt32(32,result,true);return new DataView(memory.buffer,32,32);
  }
  w.lighting=createArenaLighting(native,memory,()=>160);return w;
}
test('live light toggle restores a weather transition and advances the original clock across midnight',()=>{
  const w=world(), weather=w.weather.slice();
  w.lighting.setNatural(true);
  assert.equal(w.clock,16*3600+40*60);assert.equal(w.grade,27);
  assert.deepEqual(w.weather,[modelHash('CLEAR'),modelHash('CLOUDS'),0.65]);
  const n=w.calls.length;w.lighting.setNatural(true);assert.equal(w.calls.length,n);
  w.clock+=75;w.lighting.setNatural(false);
  assert.equal(w.clock,15);assert.deepEqual(w.weather,weather);assert.equal(w.grade,-1);
});
test('preserves an existing grade and leaves a subsequent external grade in place',()=>{
  const a=world(75);a.lighting.setNatural(true);a.lighting.setNatural(false);
  assert.equal(a.grade,75);assert.ok(!a.calls.includes('SET_TIMECYCLE_MODIFIER'));
  const b=world();b.lighting.setNatural(true);b.grade=76;b.lighting.setNatural(false);assert.equal(b.grade,76);
});
