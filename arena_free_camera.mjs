// Coordinates use GrandV's Z-up world. Angles here are radians.
export function createFreeCamera(){
  let at=null,yaw=0,pitch=0,roll=0,fov=64,last=0;
  const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  function frame(center,previous,input,now,clip){
    const {keys=0,dx=0,dy=0,zoom=0,reset=false}=input;
    if(!at || reset){
      const look=(!reset && previous?.look) || [center[0],center[1],center[2]+1.8];
      at=(!reset && previous?.at?.slice()) || clip(look,[look[0]-6,look[1]-27,look[2]+13]);
      const aim=look.map((v,i)=>v-at[i]);
      yaw=Math.atan2(aim[0],aim[1]);pitch=Math.atan2(aim[2],Math.hypot(aim[0],aim[1]));
      roll=0;fov=64;last=now;
    }
    const dt=clamp((now-last)/1000,0,.15);last=now;
    const axis=(plus,minus)=>Number(!!(keys&plus))-Number(!!(keys&minus));
    yaw+=dx*.004+axis(256,128)*dt*1.6;
    pitch=clamp(pitch-dy*.004+axis(512,1024)*dt*1.4,-1.53,1.53);
    roll+=axis(2048,4096)*dt*1.2;
    fov=clamp(fov+zoom+axis(16384,8192)*dt*45,22,105);
    const forward=[Math.sin(yaw)*Math.cos(pitch),Math.cos(yaw)*Math.cos(pitch),Math.sin(pitch)];
    const right=[Math.cos(yaw),-Math.sin(yaw),0];
    const move=forward.map((v,i)=>v*axis(1,2)+right[i]*axis(8,4)+(i===2?axis(16,32):0));
    const step=dt*(keys&64?42:13)/Math.max(1,Math.hypot(...move));
    if(step && move.some(Boolean))at=clip(at,at.map((v,i)=>v+move[i]*step));
    return {at:at.slice(),look:at.map((v,i)=>v+forward[i]*15),fov,roll:roll*180/Math.PI};
  }
  return {frame,leave(){at=null;}};
}
