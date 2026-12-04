function mountFreeCameraInput(box,command){
  const pad=document.createElement('div');
  pad.tabIndex=0;pad.setAttribute('aria-label','Free camera viewport');
  pad.style.cssText='position:fixed;inset:0;z-index:11999;touch-action:none;cursor:grab;outline:none';
  pad.hidden=true;document.body.append(pad);
  const controls=document.createElement('div'),reset=document.createElement('button');
  controls.style.cssText='font-size:12px;margin:4px 0';
  controls.append('WASD move · Q/E down/up · drag or arrows look · wheel or +/− zoom · Z/X roll · Shift fast ');
  reset.textContent='Recenter';reset.type='button';controls.append(reset);
  box.querySelector('[aria-label="Camera"]').parentElement.parentElement.after(controls);controls.hidden=true;
  const mapping={KeyW:1,KeyS:2,KeyA:4,KeyD:8,KeyE:16,KeyQ:32,ShiftLeft:64,ShiftRight:64,
    ArrowLeft:128,ArrowRight:256,ArrowUp:512,ArrowDown:1024,KeyZ:2048,KeyX:4096,Equal:8192,Minus:16384};
  const pressed=new Set();let pointer=null;
  function clear(){pressed.clear();Atomics.store(command,8,0);pointer=null;pad.style.cursor='grab';}
  function center(){Atomics.store(command,12,1);pad.focus({preventScroll:true});}
  reset.onclick=center;
  function key(e){
    if(pad.hidden || e.ctrlKey || e.metaKey || e.altKey || (box.contains(e.target) && e.target!==reset))return;
    if(!mapping[e.code] && e.code!=='KeyR')return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.code==='KeyR'){if(e.type==='keydown' && !e.repeat)center();return;}
    if(e.type==='keydown')pressed.add(e.code);else pressed.delete(e.code);
    let mask=0;for(const code of pressed)mask|=mapping[code];
    Atomics.store(command,8,mask);
  }
  window.addEventListener('keydown',key,true);window.addEventListener('keyup',key,true);
  window.addEventListener('blur',clear);pad.onblur=clear;
  pad.onpointerdown=e=>{
    if(pointer!==null)return;
    pointer=e.pointerId;pad.focus({preventScroll:true});pad.setPointerCapture(pointer);
    pad.style.cursor='grabbing';e.preventDefault();
  };
  pad.onpointermove=e=>{
    if(pointer!==e.pointerId)return;
    Atomics.add(command,9,Math.round(e.movementX));Atomics.add(command,10,Math.round(e.movementY));
  };
  pad.onlostpointercapture=pad.onpointercancel=()=>{pointer=null;pad.style.cursor='grab';};
  pad.addEventListener('wheel',e=>{
    e.preventDefault();e.stopPropagation();
    Atomics.add(command,11,Math.sign(e.deltaY)*3);
  },{passive:false});
  return enabled=>{
    if(enabled===!pad.hidden)return;
    clear();for(let i=9;i<=12;i++)Atomics.store(command,i,0);
    controls.hidden=pad.hidden=!enabled;
    if(enabled){if(document.pointerLockElement)document.exitPointerLock();pad.focus({preventScroll:true});}
  };
}
