// A fast step can pass completely through the target between rendered frames.
export function sweptDistance(a,b,point){
  const step=b.map((v,i)=>v-a[i]),offset=point.map((v,i)=>v-a[i]);
  const length2=step.reduce((s,v)=>s+v*v,0);
  const t=length2?Math.max(0,Math.min(1,offset.reduce((s,v,i)=>s+v*step[i],0)/length2)):0;
  return Math.hypot(...offset.map((v,i)=>v-t*step[i]));
}
export function breathStrength(origin,axis,point){
  const offset=point.map((v,i)=>v-origin[i]),along=offset.reduce((s,v,i)=>s+v*axis[i],0);
  if(along<0 || along>46)return 0;
  const width=1.8+.29*along,side=Math.hypot(...offset.map((v,i)=>v-along*axis[i]));
  return side>width?0:1-.45*along/46;
}
