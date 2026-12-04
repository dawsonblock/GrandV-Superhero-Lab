function mountHeroArena(worker, worldReady, roster) {
  if(location.hash !== '#arena') return null;
  const buffer = new SharedArrayBuffer(52);
  const command = new Int32Array(buffer);
  const box = document.createElement('section');
  box.style.cssText='position:fixed;bottom:44px;right:14px;z-index:12000;max-width:370px;background:#111823ec;color:#f8f8f8;border:1px solid #657383;border-radius:9px;padding:10px 13px;font:14px/1.45 system-ui;pointer-events:auto;text-align:left';
  box.innerHTML = '<strong>Superhero Arena</strong><div class="arena-status">Loading the city…</div><div class="arena-health"></div><div class="arena-move"></div><div class="arena-movement"></div><div class="arena-collateral"></div><div style="margin-top:5px"><label>Camera <select aria-label="Camera"><option value="0">Auto · living heroes</option><option value="1">Batman</option><option value="2">Superman</option><option value="3">Wonder Woman</option><option value="5">Free camera</option></select></label> <select aria-label="Camera distance"><option value="0">Wide · 12 m</option><option value="1">Far · 20 m</option><option value="2">First person</option></select> <span class="arena-subject"></span></div><div style="margin-top:5px"><select aria-label="Matchup"><option value="7">Three-way battle</option><option value="64">Daily life</option><option value="128">Free roam · Manhunt</option><option value="15">Heroes vs Police</option><option value="3">Batman vs Superman</option><option value="5">Batman vs Wonder Woman</option><option value="6">Superman vs Wonder Woman</option></select> <button class="arena-round-control" disabled>Start fight</button></div>';
  document.body.append(box);
  const status = box.querySelector('.arena-status'), health = box.querySelector('.arena-health'), move = box.querySelector('.arena-move');
  const camera = box.querySelector('[aria-label="Camera"]'), subject=box.querySelector('.arena-subject'), collateral=box.querySelector('.arena-collateral');
  const distance=box.querySelector('[aria-label="Camera distance"]');
  distance.onchange=()=>Atomics.store(command,2,Number(distance.value));
  const enableFree=mountFreeCameraInput(box,command);
  camera.onchange=()=>{Atomics.store(command,1,Number(camera.value));modeControls();};
  const select = box.querySelector('[aria-label="Matchup"]'), button = box.querySelector('.arena-round-control');
  const kyle=roster.find(h=>h.key==='jackedkyle');
  const mounted=JSON.parse(new URLSearchParams(location.search).get('modpackages')||'[]');
  if(kyle && mounted.includes(kyle.id) && mounted.includes(kyle.animationPackage?.id)){
    camera.add(new Option(kyle.name,'4'));
    select.add(new Option('Heroes Showdown · All four','279'));
    select.add(new Option('Four-way battle','23'));
    select.add(new Option('All four vs Police','31'));
    select.add(new Option('Jacked Kyle vs Five Stars','56'));
    for(const [name,mask] of [['Batman',17],['Superman',18],['Wonder Woman',20]]){
      select.add(new Option('Jacked Kyle vs '+name,String(mask)));
    }
  }
  // Reapply the user's matchup and camera after a graphics restart.
  const startLabel=document.createElement('label'), startStars=document.createElement('select');
  startLabel.append(' Starting stars ',startStars);
  for(let n=0;n<=5;n++)startStars.add(new Option(String(n),String(n)));
  startStars.value='1';select.after(startLabel);
  const selections=[select,camera,distance,startStars];
  try{
    const saved=JSON.parse(sessionStorage.getItem('arena-view-on-restart'));
    sessionStorage.removeItem('arena-view-on-restart');
    if(Array.isArray(saved))selections.forEach((field,i)=>{
      if([...field.options].some(option=>option.value===saved[i]))field.value=saved[i];
    });
  }catch{}
  function modeControls(){
    const daily=select.value==='64';
    const manhunt=select.value==='128';
    startLabel.hidden=!manhunt;
    const manual=camera.value==='5' && !daily && !manhunt;
    camera.closest('label').hidden=daily || manhunt;distance.hidden=manhunt || manual;
    enableFree(active && manual);
    if(!active)button.textContent=manhunt?'Start manhunt':daily?'Start daily life':'Start fight';
  }
  let active=false;
  select.addEventListener('change',()=>{
    if(select.value==='279'){camera.value='5';camera.onchange();}
    else modeControls();
  });
  modeControls();
  distance.onchange();camera.onchange();
  const graphics=document.createElement('details'), title=document.createElement('summary');
  const current=Object.values(arenaGraphics.profiles).find(p=>p.settings.res===new URLSearchParams(location.search).get('res'));
  title.textContent=current?'Graphics · '+current.label:'Graphics';
  title.style.cursor='pointer';graphics.style.marginTop='5px';graphics.append(title);
  const lightLabel=document.createElement('label'), light=document.createElement('select');
  lightLabel.textContent='Lighting ';
  light.add(new Option('Game lighting','0'));
  light.add(new Option('Natural afternoon','1'));
  try{if(localStorage.getItem('grandv-arena-natural-light')==='1')light.value='1';}catch{}
  const setLighting=()=>Atomics.store(command,3,Number(light.value));
  setLighting();
  light.onchange=()=>{
    setLighting();
    try{localStorage.setItem('grandv-arena-natural-light',light.value);}catch{}
  };
  lightLabel.append(light);graphics.append(lightLabel);
  for(const [name,profile] of Object.entries(arenaGraphics.profiles)){
    if(profile===current)continue;
    const link=document.createElement('a');
    link.href='/arena?graphics='+name;link.textContent='Restart in '+profile.label;
    link.style.cssText='display:block;color:#b8d4ff';
    link.addEventListener('click',()=>{
      try{sessionStorage.setItem('arena-view-on-restart',JSON.stringify(selections.map(f=>f.value)));}catch{}
    });
    graphics.append(link);
  }
  box.append(graphics);
  const losses=document.createElement('div');
  losses.className='arena-officer-losses';collateral.after(losses);
  let cityCount=0,officerDeaths=0;
  const lossText=n=>'Officers down '+n+(n<6?' / 6 for six stars':' · Citywide alert · '+cityCount+' city patrol officers');
  const witnessEvent=mountWitnessInterviews(box,command);
  for(const event of ['mousedown','pointerdown','keydown','keyup','click']) box.addEventListener(event,e=>e.stopPropagation());
  const send = data => fetch('/__arena_event',{method:'POST',body:JSON.stringify(data)}).catch(()=>{});
  const movement=box.querySelector('.arena-movement'), lastMovement=new Map();
  let ended=false, coop=false, stars=0, following='Player';
  function showMovement(){
    movement.textContent=lastMovement.get(following)||'';
  }
  function start() {
    cityCount=0;officerDeaths=0;
    losses.textContent=['56','128'].includes(select.value)?lossText(0):'';
    lastMovement.clear();following='Player';stars=0;showMovement();
    active=true;modeControls(); ended=false; status.textContent=select.value==='64'?'Setting up the neighborhood…':'Calling fighters…'; health.textContent=''; move.textContent=''; collateral.textContent='';
    button.disabled=true; select.disabled=true; button.textContent=select.value==='64'?'Stop daily life':'Stop fight';
    if(select.value==='128'){
      button.textContent='Stop manhunt';status.textContent='Starting free roam…';startStars.disabled=true;
    }
    Atomics.store(command,0,Number(select.value)+(select.value==='128'?Number(startStars.value):0));
  }
  button.onclick=()=>{ if(active){Atomics.store(command,0,-1);button.disabled=true;} else start(); };
  worker.addEventListener('message', e=>{
    const ev=e.data.arenaEvent;
    if(!ev)return;
    witnessEvent(ev);
    if(['npc_choice','npc_roster'].includes(ev.type))return;
    send(ev);
    if(ev.type==='loading'){coop=ev.coop;button.disabled=false;status.textContent=ev.dailyLife?'Loading the neighborhood…':'Loading '+ev.names.join(', ');}
    if(ev.type==='officer_losses'){officerDeaths=ev.deaths;losses.textContent=lossText(officerDeaths);}
    if(ev.type==='city_dispatch'){cityCount=ev.responding;losses.textContent=lossText(officerDeaths);}
    if(ev.type==='six_star'){stars=6;status.textContent='Wanted ★★★★★★';}
    if(ev.type==='manhunt_status'){
      if(!ev.stars)cityCount=0;officerDeaths=ev.deaths;losses.textContent=lossText(officerDeaths);
      status.textContent=ev.stars?'Wanted '+ '★'.repeat(ev.stars)+' · '+ev.phase:ev.phase;
      health.textContent=ev.active+' responding officers';
      collateral.textContent=[ev.weaponHeat?'Weapon reported':'',ev.vehicleHeat?'Vehicle reported':''].filter(Boolean).join(' · ');
    }
    if(ev.type==='manhunt_report')move.textContent=ev.reason;
    if(ev.type==='wanted'){stars=ev.stars;status.textContent='Wanted '+ '★'.repeat(stars);}
    if(ev.type==='attack'&&!ended)status.textContent=stars?'Wanted '+ '★'.repeat(stars):'Fight in progress';
    if(ev.type==='move')move.textContent=ev.from+' · '+ev.move+' → '+ev.to;
    if(ev.type==='leap_target' && !ended)move.textContent='Jacked Kyle · '+(ev.target==='patrol car'?'Jumping toward patrol car':'Leaping ground smash');
    if(ev.type==='landing_punch' && !ended)move.textContent='Jacked Kyle · '+(ev.target==='patrol car'?'Patrol car roof punch':'Ground punch')+' · '+ev.rise+' m leap';
    if(ev.type==='officer_throw' && !ended){
      if(ev.stage==='grab')move.textContent='Jacked Kyle grabs '+ev.to;
      if(ev.stage==='release')move.textContent=ev.from+' thrown toward '+ev.to;
      if(ev.stage==='impact')move.textContent=ev.from+' hits '+ev.to+' · '+ev.metres+' m throw';
    }
    if(ev.type==='hulk_impact' && !ended && ev.clip==='wrecking_combo'){
      const hit=['Body shot','Cross','Uppercut'][ev.beat-1];
      move.textContent='Jacked Kyle · '+hit+' → '+ev.target;
    }
    if(ev.type==='health'){
      const officers=ev.fighters.filter(f=>f.team==='Police');
      health.textContent=ev.fighters.filter(f=>f.team!=='Police').map(f=>f.name+' '+(f.alive?f.hp+' HP':'out')).join(' · ');
      if(coop)health.textContent+=' · Police '+officers.filter(f=>f.alive).length+'/'+officers.length;
    }
    if(ev.type==='camera'){following=ev.name;subject.textContent=ev.name==='Player'?'':ev.name;showMovement();}
    if(ev.type==='movement'){lastMovement.set(ev.from,ev.from+' · '+ev.move);showMovement();}
    if(ev.type==='street'){
      if(select.value==='64'){status.textContent='Daily life';collateral.textContent=ev.civilian+' residents';}
      else collateral.textContent=ev.civilian+' bystanders · '+ev.vehicle+' vehicles';
    }
    if(ev.type==='health'||ev.type==='collateral')collateral.textContent='Civilians: '+ev.killed+' dead, '+ev.injured+' injured · '+ev.wrecks+' wrecks · '+ev.debris+' displaced props · '+ev.collapsed+' collapsed stacks';
    if(ev.type==='result'){button.disabled=false;button.textContent='Stop watching';ended=true;move.textContent='';movement.textContent='';status.textContent=ev.winner?ev.winner+(['Heroes','Police'].includes(ev.winner)?' win!':' wins!'):ev.reason==='time limit'?'Draw at the time limit':'Double knockout';}
    if(['done','cleanup_failed','error'].includes(ev.type)){
      active=false;enableFree(false); movement.textContent=''; subject.textContent='';select.disabled=false;button.disabled=ev.type==='cleanup_failed'||ev.errors?.length>0||box.dataset.cleanupFailed==='true';
      if(ev.type==='cleanup_failed') {box.dataset.cleanupFailed='true'; ended=true;status.textContent='Cleanup incomplete. Reload the arena.'; }
      if(ev.type==='error') {ended=true;status.textContent=ev.message;}
      if(ev.type==='done'&&!ended)status.textContent='Round stopped';
      losses.textContent='';startStars.disabled=false;button.textContent=select.value==='128'?'Restart manhunt':select.value==='64'?'Restart daily life':'Rematch';
      if(select.value==='128'){health.textContent='';move.textContent='';collateral.textContent='';}
    }
  });
  worker.addEventListener('error',e=>send({type:'engine_error',message:e.message}));
  const watch = setInterval(()=>{
    if(worldReady()){clearInterval(watch);start();}
    else if(document.getElementById('hud')?.dataset.crashDetails){clearInterval(watch);send({type:'engine_error',message:document.getElementById('hud').dataset.crashDetails});}
  },500);
  return buffer;
}
