function mountWitnessInterviews(box, control) {
  const panel=document.createElement('details');
  panel.style.marginTop='6px';
  panel.innerHTML='<summary style="cursor:pointer">Talk to a witness</summary><div class="witness-reaction" aria-live="off"></div><label>Witness <select aria-label="Witness"></select></label><div class="witness-lines" role="log" style="max-height:110px;overflow:auto;white-space:pre-wrap;margin:4px 0"></div><form style="display:flex;gap:4px"><input aria-label="Ask a witness" maxlength="240" placeholder="What happened?" style="min-width:0;flex:1"><button type="submit">Ask</button></form><small role="status"></small>';
  box.append(panel);
  const dispatch=document.createElement('div');
  dispatch.className='arena-squad';
  panel.before(dispatch);
  const exchange=document.createElement('div');
  exchange.className='arena-conversation';
  panel.before(exchange);
  let exchangeTimer;
  const select=panel.querySelector('select'), input=panel.querySelector('input'), form=panel.querySelector('form');
  const closeup=document.createElement('button');
  closeup.type='button';select.parentElement.after(closeup);
  let faceId=0;
  function faceView(id){
    faceId=id;
    if(control.length>7)Atomics.store(control,7,id);
    closeup.textContent=id?'Leave close-up':'Face-to-face view';
    closeup.setAttribute('aria-pressed',String(!!id));
  }
  closeup.onclick=()=>{faceView(faceId?0:Number(select.value));if(faceId)input.focus();};
  const lines=panel.querySelector('[role=log]'), status=panel.querySelector('[role=status]'), ask=form.querySelector('button');
  const reaction=panel.querySelector('.witness-reaction');
  const histories=new Map();
  const activities={work_travel:'heading to work',work_arrived:'at the delivery site',work_active:'checking deliveries',
    shop_travel:'going shopping',shop_arrived:'at the fruit stand',shop_active:'browsing produce',
    meet_travel:'going to meet a friend',meet_arrived:'waiting for a friend',meet_active:'talking with a friend'};
  const actions={flee:'running from danger',warn:'warning others',watch:'watching the disturbance','stay on task':'staying on assignment',
    'alert squad':'alerting the squad',reposition:'moving to a new position','meeting witness':'turning to talk',
    speaking:'speaking face to face',listening:'listening face to face'};
  const summary=panel.querySelector('summary');
  let round=null, people=[], talk=null, decision=null, squad=null;
  function showDispatch(){
    if(!squad){dispatch.textContent='';return;}
    const updates=[...squad.status].map(([name,state])=>name+' '+state);
    dispatch.textContent=[squad.reporter+' alerted the squad',...updates].join(' · ');
  }
  function cancelTalk(){
    talk?.abort(); talk=null;
  }
  function render(){
    Atomics.store(control,6,Number(select.value)||0);
    closeup.disabled=!select.value || control.length<8;
    lines.textContent=(histories.get(select.value)||[]).map(t=>t.speaker+' · '+t.text).join('\n');
    lines.scrollTop=lines.scrollHeight;
    input.disabled=ask.disabled=!select.value || !!talk;
  }
  function reset(epoch=null){
    cancelTalk();decision?.abort();decision=null;round=epoch;
    clearTimeout(exchangeTimer);exchange.textContent='';
    people=[];histories.clear();select.replaceChildren();input.value='';faceView(0);render();
    status.textContent='Waiting for witnesses.';reaction.textContent='';squad=null;showDispatch();
  }
  reset();
  select.onchange=()=>{cancelTalk();if(faceId)faceView(Number(select.value));input.value='';status.textContent='';render();};
  panel.ontoggle=()=>{if(!panel.open){cancelTalk();faceView(0);status.textContent='';render();}};
  async function request(payload,controller,ms){
    const timer=setTimeout(()=>controller.abort(),ms);
    try {
      const res=await fetch('/__arena_npc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:controller.signal});
      if(!res.ok)throw Error('Witness service unavailable');
      return await res.json();
    }finally{clearTimeout(timer);}
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    const question=input.value.trim() || 'What happened?';
    const w=people.find(p=>String(p.id)===select.value);
    if(!w || talk)return;
    const id=select.value, epoch=round, controller=new AbortController();
    talk=controller;
    const history=histories.get(id)||[];
    const prior=history.slice(-4).map(t=>t.speaker+': '+t.text).join('\n');
    history.push({speaker:'You',text:question});histories.set(id,history);
    render();status.textContent='Listening…';input.value='';
    try{
      const answer=await request({mode:'talk',role:w.role,action:w.action,routine:w.routine,friend:w.friend,question,facts:w.facts,previous:prior},controller,9500);
      if(talk!==controller || epoch!==round || id!==select.value)return;
      history.push({speaker:w.label,text:answer.reply});
      if(history.length>16)history.splice(0,history.length-16);
      status.textContent=answer.source==='activity'?'Current activity':answer.source==='model'?'Local AI reply':answer.source==='memory'?'Witness memory':'Witness memory reply · model unavailable';
    }catch{
      if(talk===controller)status.textContent='Could not reach the witness service. Try again.';
    }finally{
      if(talk===controller){talk=null;render();if(panel.open)input.focus();}
    }
  };
  return function receive(ev){
    if(ev.type==='loading'){
      reset(ev.round);panel.hidden=!!ev.manhunt;summary.textContent=ev.dailyLife?'Follow and talk to a resident':'Talk to a witness';
      panel.open=!!ev.dailyLife;return;
    }
    if(['done','cleanup_failed','error'].includes(ev.type)){reset();return;}
    if(ev.round!==round)return;
    if(ev.type==='face_view_unavailable' && ev.id===faceId){
      faceView(0);status.textContent='There is no clear view of this witness.';
    }
    if(ev.type==='result'){decision?.abort();decision=null;squad=null;showDispatch();}
    if(ev.type==='npc_roster'){
      const selected=select.value, priorIds=people.map(w=>w.id).join(',');
      people=ev.people;
      if(priorIds!==people.map(w=>w.id).join(',')){
        select.replaceChildren(...people.map(w=>new Option(w.label,String(w.id))));
        if(people.some(w=>String(w.id)===selected))select.value=selected;
        if(selected!==select.value){cancelTalk();faceView(0);status.textContent=selected?'That witness is no longer available.':'';}
        if(!people.length)status.textContent='No surviving witnesses available.';
        render();
      }
      for(const [i,w] of people.entries()){
        const senses=new Set(w.facts.map(f=>f.sense));
        const detail=senses.has('saw')?'eyewitness':senses.has('heard')?'heard something':senses.has('told')?'was warned':'';
        const activity=actions[w.action] || activities[w.routine];
        const label=[w.label,w.occupation,activity,detail].filter(Boolean).join(' · ');
        if(select.options[i].text!==label)select.options[i].text=label;
      }
    }
    if(ev.type==='npc_reaction'){
      reaction.textContent=ev.name+' · '+actions[ev.action]+(ev.source==='model'?' · Local AI':' · Reflex');
    }
    if(ev.type==='face_exchange'){
      const line=ev.kind==='squad'?"Heads up. Let's spread out.":"Watch out! There’s trouble nearby.";
      exchange.textContent=ev.speaker+' to '+ev.listener+' · “'+line+'”';
      clearTimeout(exchangeTimer);exchangeTimer=setTimeout(()=>{exchange.textContent='';},3600);
    }
    if(ev.type==='squad_alert'){
      squad={reporter:ev.reporter,incident:ev.incident,status:new Map(ev.responders.map(o=>[o.name,'moving']))};
      showDispatch();
    }
    if(ev.type==='squad_move' && squad?.incident===ev.incident){
      const state=ev.reason==='arrived'?'in position':ev.reason==='interrupted'?'interrupted':'stopped moving';
      squad.status.set(ev.name,state);showDispatch();
    }
    if(ev.type==='npc_choice'){
      decision?.abort();
      const controller=new AbortController();
      decision=controller;
      request({mode:ev.mode||'choice',finished:ev.finished,hour:ev.hour,role:ev.role,observation:ev.observation,distance:ev.distance,options:ev.options},controller,5000)
        .then(answer=>{
          if(round!==ev.round || decision!==controller)return;
          Atomics.store(control,5,answer.index);Atomics.store(control,4,ev.ticket);
        }).catch(()=>{}).finally(()=>{if(decision===controller)decision=null;});
    }
  };
}
