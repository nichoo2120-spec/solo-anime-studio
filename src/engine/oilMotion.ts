import type {Point} from '../core/model';

/** Use the recent travel of the bristles to soften turns and ignore tiny
 * moves from the tablet. The last short chord still steers the tip. */
export function oilDragHeading(points:Point[],end:Point,previous:number,size:number,fallback:number){
 const near=Math.max(.45,size*.035),reach=Math.max(near,size*.24);
 let distance=0,x=end.x,y=end.y;
 let quickAngle:number|undefined;
 for(let i=previous;i>=0;i--){
  const p=points[i],step=Math.hypot(x-p.x,y-p.y);
  if(step===0)continue;
  const next=distance+step;
  if(quickAngle===undefined&&next>=near){
   const t=(near-distance)/step;
   quickAngle=Math.atan2(end.y-(y+(p.y-y)*t),end.x-(x+(p.x-x)*t));
  }
  if(next>=reach){
   const t=(reach-distance)/step;
   x+=(p.x-x)*t;
   y+=(p.y-y)*t;
   break;
  }
  x=p.x;
  y=p.y;
  distance=next;
 }
 if(Math.hypot(end.x-x,end.y-y)<.15&&quickAngle===undefined)return fallback;
 const settled=Math.atan2(end.y-y,end.x-x);
 if(quickAngle===undefined)return settled;
 const turn=settled-quickAngle;
 const lag=Math.atan2(Math.sin(turn),Math.cos(turn));
 return quickAngle+Math.max(-.42,Math.min(.42,lag*.48));
}
