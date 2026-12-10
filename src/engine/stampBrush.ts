import {oilDragHeading} from './oilMotion';
import {oilContactBounds} from './oilContact';
import {SweptOil} from './sweptOil';
import {oilNib,shadeImpasto} from './impasto';
import {carriedOilPigment} from './oilPigment';
import {dragOilRelief} from './oilReliefTransport';
import {oilBristleSpread,oilFlatLength,oilFlatSpread,oilPaintLoad,oilUsesPressureLoad,oilWidthPressure} from '../core/impasto';
import {secondaryBitmapTip} from './bitmapTips';
import type {BitmapMask} from '../core/bitmapBrush';
/** v0.5.241 Stamp engine for Tip shape (stretch / squeeze) and Dual Brush.
 *
 * In plain words:
 * - The brush's tip image (its painting tip and texture) is stamped along the
 *   line. Each stamp can be squeezed (Roundness), stretched (Scale X / Y),
 *   turned (Angle, optionally following the line or the pen tilt) and flipped.
 * - Dual Brush stamps a second tip along the same line (its own size, spacing
 *   and scatter) and combines the two by a blend mode, like Photoshop.
 * - Everything is a pure function of the saved stroke, so live == reload.
 */
import {drawNatureStroke,natureExtent} from './natureRaster';
import type {NatureTip} from '../core/natureBrush';
import {secondaryNatureAtlas,natureTipPixels} from './natureTips';
import type {Point,Stroke} from '../core/model';
import type {DualMode} from '../core/brushShape';
import {paintingNib,erodePaintingGrain,paintHash} from './paintingTips';
import {paintSamples,type PaintSamples} from './paintPass';
import {pressureResponse,taperFactor,type strokeGeometry} from './strokeGeometry';
import {widthResponse,opacityResponse} from './pressureChannels';
import type {RasterRegion} from './liveRaster';

const clamp=(v:number)=>v<0?0:v>1?1:v;
function stampSpacing(s:Stroke) {
 const spacing=s.tipSpacing??.1;
 return Math.max(.02,Math.min(.5,(s.impastoVersion??0)>=13&&s.pressure?spacing*.73:spacing));
}
const idSeed=(id:string)=>{let h=2166136261;for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),16777619);return (h>>>0)%100003;};
type Canvasish=HTMLCanvasElement;
const make=(w:number,h:number):Canvasish=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
let surfaceA:Canvasish|undefined,surfaceB:Canvasish|undefined;
const fit=(c:Canvasish|undefined,w:number,h:number)=>{if(!c)return make(w,h);if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;return c;};

export type StampDab={x:number;y:number;rx:number;ry:number;angle:number;level:number;index:number;pressure?:number;paintLoad?:number;heading?:number};
/** The largest half-extent of a stamp relative to the brush size (bounds padding). */
export function stampExtent(s:Stroke){
 if(s.natureVersion===1)return natureExtent(s);
 const sx=s.tsScaleX??1,sy=(s.tsScaleY??1)*(s.tsRoundness??1),main=Math.max(sx,sy)*.75;
 if(s.brushBlendVersion===4||s.brushBlendVersion===6||((s.brushBlendVersion??0)>=7)){
  const tilt=s.tsTilt?2.5:1;
  const dual=s.dbTip?(s.dbScale??.45)*.75+(s.dbScatter??0)*1.04:0;
  return Math.max(Math.max(sx*tilt,sy)*.75,dual,.6);
 }
 const dual=s.dbTip?(s.dbScale??.45)*.75+(s.dbScatter??0)*.5:0;
 return Math.max(main,dual,.6);
}
function tiltAt(raw:Point[],cum:number[],f:number){
 if(!raw.length)return undefined;const total=cum[cum.length-1]||0,target=f*total;let i=1;while(i<cum.length-1&&cum[i]<target)i++;
 const a=raw[Math.max(0,i-1)] as Point&{az?:number;alt?:number},b=(raw[i]??a) as Point&{az?:number;alt?:number};
 if(a.az===undefined&&b.az===undefined)return undefined;const span=(cum[i]??0)-(cum[i-1]??0),t=span>0?clamp((target-(cum[i-1]??0))/span):0;
 let d=(b.az??a.az!)-(a.az??b.az!);while(d>180)d-=360;while(d<-180)d+=360;
 return {az:(a.az??b.az!)+d*t,alt:(a.alt??b.alt??90)+((b.alt??a.alt??90)-(a.alt??b.alt??90))*t};
}
/** Main dabs: position, size, shape and level along the stroke. */
export function stampDabs(s:Stroke,samples:PaintSamples):StampDab[]{
 const out:StampDab[]=[];if(!samples.points.length)return out;
 const raw=s.points,cum:number[]=[0];for(let i=1;i<raw.length;i++)cum.push(cum[i-1]+Math.hypot(raw[i].x-raw[i-1].x,raw[i].y-raw[i-1].y));
 const spacing=stampSpacing(s),sx=(s.tsScaleX??1)*(s.tsFlipX?-1:1),sy=(s.tsScaleY??1)*(s.tsRoundness??1)*(s.tsFlipY?-1:1),base=(s.tsAngle??0)*Math.PI/180;
 const tailSpan=Math.min(samples.total*.38,s.size*(s.oilTip==='flat'?.48:.58));
 const tailPressure=samples.points.at(-1)?.p??1;
 const loadByPressure=oilUsesPressureLoad(s),flex=(s.impastoVersion??0)>=22;
 let segment=1,d=0,index=0,heading=0;
 const at=(dist:number)=>{
  while(segment<samples.points.length-1&&samples.arc[segment]<dist)segment++;
  const a=samples.points[Math.max(0,segment-1)]??samples.points[0],b=samples.points[segment]??a,start=samples.arc[segment-1]??0,span=(samples.arc[segment]??0)-start,t=span?clamp((dist-start)/span):0;
  const p={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,p:a.p+(b.p-a.p)*t,v:(a.v??.65)+((b.v??.65)-(a.v??.65))*t};
  const pressure=s.pressure?pressureResponse(p.p**s.response,s.pressureCurve):1;
  const eased=oilWidthPressure(s,pressure);
  const width=s.pressure&&s.pressureWidth!==false||s.velocityTaper?widthResponse(eased*(s.velocityTaper?p.v:1),s):1;
  const tipTail=!flex&&(s.impastoVersion??0)>=3&&tailSpan>0&&s.pressure&&s.pressureWidth!==false?
   1-((s.impastoVersion??0)>=7?.36:.78)*(1-clamp(tailPressure))*(1-clamp((samples.total-dist)/tailSpan)**.65):1;
  const radius=Math.max(.35,s.size*.5*width*tipTail*taperFactor(dist,samples.total,s.taperStart,s.taperEnd,Math.max(64,s.size*12)));
  let angle=base,rx=radius*Math.abs(sx),ry=radius*Math.abs(sy);
  if(s.pressure){
   if(flex){rx*=oilFlatSpread(pressure);ry*=oilFlatLength(pressure);}
   else if((s.impastoVersion??0)>=9)rx*=oilBristleSpread(s.size,dist,pressure);
  }
  // Keep the direction available for pigment transport even if tip rotation is disabled.
  if((s.tsFollow||loadByPressure)&&samples.points.length>1){
   let start=segment-1,end=segment;
   if((s.impastoVersion??0)>=2){
    const span=s.size*.13;
    while(start>0&&dist-samples.arc[start]<span)start--;
    while(end<samples.points.length-1&&samples.arc[end]-dist<span)end++;
   }
   const from=samples.points[start]??a,to=samples.points[end]??b;
   const dx=to.x-from.x,dy=to.y-from.y;
   if(flex){
    const fallback=dist===0?Math.atan2(samples.points[1].y-p.y,samples.points[1].x-p.x):heading;
    heading=oilDragHeading(samples.points,p,segment-1,s.size,fallback);
   }else if((s.impastoVersion??0)<5||!s.pressure||dx*dx+dy*dy>.04)heading=Math.atan2(dy,dx);
   if(s.tsFollow)angle+=heading+Math.PI/2;
  }
  if(s.tsTilt){const tilt=tiltAt(raw,cum,samples.total?dist/samples.total:0);if(tilt){angle+=tilt.az*Math.PI/180;const lean=1-clamp(tilt.alt/90);rx*=1+1.5*lean;}}
  const level=clamp((s.flow??1)*(s.pressure&&s.pressureFlow?pressure:1)*(s.pressure&&s.pressureOpacity?opacityResponse(pressure,s):1));
  const dab={x:p.x,y:p.y,rx:rx*Math.sign(sx||1),ry:ry*Math.sign(sy||1),angle,level,pressure:(s.impastoVersion??0)>=2?pressure*tipTail:undefined,index:index++};
  out.push(loadByPressure?{...dab,paintLoad:oilPaintLoad(s,pressure),heading}:dab);
  return radius;
 };
 for(;;){const r=at(Math.min(d,samples.total));if(d>=samples.total)break;d+=Math.max(.4,2*r*Math.min(Math.abs(sx),Math.abs(sy),1)*spacing);}
 return out;
}
/** Second-tip dabs (Dual Brush): own size, spacing, scatter and count. */
export function dualDabs(s:Stroke,samples:PaintSamples):StampDab[]{
 const out:StampDab[]=[];if(!s.dbTip||!samples.points.length)return out;
 const D=Math.max(1,s.size*(s.dbScale??.45)),step=Math.max(.5,D*(s.dbSpacing??.25)),count=Math.max(1,Math.min(5,Math.round(s.dbCount??1))),scatter=(s.dbScatter??0)*s.size,seed=idSeed(s.id);
 let segment=1,index=0;
 for(let d=0;d<=samples.total+1e-6;d+=step){
  while(segment<samples.points.length-1&&samples.arc[segment]<d)segment++;
  const a=samples.points[Math.max(0,segment-1)]??samples.points[0],b=samples.points[segment]??a,start=samples.arc[segment-1]??0,span=(samples.arc[segment]??0)-start,t=span?clamp((d-start)/span):0;
  const x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t,len=Math.hypot(b.x-a.x,b.y-a.y)||1,nx=-(b.y-a.y)/len,ny=(b.x-a.x)/len;
  for(let k=0;k<count;k++){const h1=paintHash(index*7+k*131+seed,91)-.5,h2=paintHash(index*13+k*17+seed,37)-.5,h3=paintHash(index*5+k*29+seed,53);
   out.push({x:x+nx*h1*2*scatter+(b.x-a.x)/len*h2*scatter*.5,y:y+ny*h1*2*scatter+(b.y-a.y)/len*h2*scatter*.5,rx:D*.5,ry:D*.5,angle:h3*Math.PI*2,level:1,index:index*count+k});}
  index++;
 }
 return out;
}
function stamp(ctx:CanvasRenderingContext2D,dabs:StampDab[],tip:Parameters<typeof paintingNib>[0],hardness:number,texture:number,ox:number,oy:number,nature?:NatureTip,bitmap?:BitmapMask,oil?:Stroke){
 const image=bitmap?secondaryBitmapTip(bitmap):undefined;
 const max=image?Math.max(image.width,image.height):1;
 const atlas=nature?secondaryNatureAtlas(nature,texture):undefined;
 for(const d of dabs){if(d.level<=0)continue;
  ctx.setTransform(1,0,0,1,0,0);ctx.translate(d.x-ox,d.y-oy);ctx.rotate(d.angle);ctx.scale(d.rx*2,d.ry*2);ctx.globalAlpha=d.level;if(oil){ctx.drawImage(oilNib(oil,d.pressure),-.5,-.5,1,1);}else if(image){const w=image.width/max,h=image.height/max;ctx.drawImage(image,-w*.5,-h*.5,w,h);}else if(atlas){const p=natureTipPixels;ctx.drawImage(atlas,0,0,p,p,-.5,-.5,1,1);}else{const nib=paintingNib(tip,hardness,texture,d.index&3,0);ctx.drawImage(nib.canvas,nib.x,nib.y,nib.w,nib.h);}}
 ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;
}
// Normalize partial load by spacing so dense dabs do not turn low load opaque.
function oilDabCoverage(load:number,spacing:number){
 return load>=1?1:1-(1-load)**(2*Math.max(.02,Math.min(.5,spacing)));
}
function depositLoad(s:Stroke,dab:StampDab){
 const load=dab.paintLoad??1,max=s.oilMaxLoad??1;
 if((s.impastoVersion??0)>=11||(s.impastoVersion??0)<8||max===0)return load;
 return load+Math.min(.10,max)*(1-load/max);
}
let oilFootprintMask:HTMLCanvasElement|undefined;
let oilBristleMask:HTMLCanvasElement|undefined;
let currentOilStamp:HTMLCanvasElement|undefined;
let currentOilFootprint:HTMLCanvasElement|undefined;
let currentOilBristles:HTMLCanvasElement|undefined;
let pickupMask:HTMLCanvasElement|undefined;
let proportionalMask:HTMLCanvasElement|undefined;
let flattenSurface:HTMLCanvasElement|undefined;
function oilPickupContext(s:Stroke,width:number,height:number){
 if((s.impastoVersion??0)>=13){
  proportionalMask=fit(proportionalMask,width,height);
  return proportionalMask.getContext('2d',{willReadFrequently:true})!;
 }
 pickupMask=fit(pickupMask,width,height);
 return pickupMask.getContext('2d')!;
}
function oilPickupDabs(s:Stroke,dabs:StampDab[],wet:number){
 if((s.impastoVersion??0)>=13)return dabs.map(d=>({...d,
  level:d.level*clamp(((d.pressure??1)**2)*Math.sqrt(wet/.15))*(1-(d.paintLoad??1))}));
 const transfer=(s.impastoVersion??0)>=11?.82+.17*wet:(s.impastoVersion??0)>=9?.68+.30*wet:.62+.36*wet;
 return dabs.map(d=>({...d,level:d.level*oilDabCoverage((1-(d.paintLoad??1))*transfer,s.tipSpacing??.055)}));
}
// Opaque gray mask -> white with alpha = gray. Same bytes as the per-channel
// loop; one 32-bit write per pixel on little-endian machines.
const littleEndian=new Uint8Array(new Uint32Array([1]).buffer)[0]===1;
function grayToWhiteAlpha(data:Uint8ClampedArray){
 if(littleEndian&&data.byteOffset%4===0){
  const words=new Uint32Array(data.buffer,data.byteOffset,data.length>>2);
  for(let i=0;i<words.length;i++)words[i]=((words[i]&255)<<24|0xffffff)>>>0;
  return;
 }
 for(let i=0;i<data.length;i+=4){
  data[i+3]=data[i];
  data[i]=data[i+1]=data[i+2]=255;
 }
}
const liftNibs=new WeakMap<HTMLCanvasElement,Map<number,HTMLCanvasElement>>();
function drawOilPickupMask(mask:CanvasRenderingContext2D,s:Stroke,dabs:StampDab[],x:number,y:number,pixelsOnly=false){
 const {width,height}=mask.canvas;
 if((s.impastoVersion??0)<13){
  mask.clearRect(0,0,width,height);
  stamp(mask,dabs,s.stampTip!,s.stampHardness??.7,s.stampTexture??0,x,y,undefined,undefined,s);
  return;
 }
 // The source loses a fraction once per pass. An opaque grayscale max mask
 // prevents overlapping dabs from each subtracting that same fraction.
 mask.fillStyle='#000';
 mask.fillRect(0,0,width,height);
 mask.globalCompositeOperation='lighten';
 for(const d of dabs){
  if(d.level<=0)continue;
  const nib=oilNib(s,d.pressure);
  const level=Math.round(d.level*64);
  if(!level)continue;
  let levels=liftNibs.get(nib);
  if(!levels){levels=new Map();liftNibs.set(nib,levels);}
  let grayscale=levels.get(level);
  if(!grayscale){
   grayscale=make(nib.width,nib.height);
   const ctx=grayscale.getContext('2d')!;
   ctx.fillStyle='#000';
   ctx.fillRect(0,0,grayscale.width,grayscale.height);
   ctx.globalAlpha=level/64;
   ctx.drawImage(nib,0,0);
   if(levels.size>=12)levels.delete(levels.keys().next().value!);
   levels.set(level,grayscale);
  }
  const cos=Math.cos(d.angle),sin=Math.sin(d.angle);
  mask.setTransform(cos*d.rx,sin*d.rx,-sin*d.ry,cos*d.ry,d.x-x,d.y-y);
  mask.drawImage(grayscale,-1,-1,2,2);
 }
 mask.resetTransform();
 mask.globalAlpha=1;
 mask.globalCompositeOperation='source-over';
 const pixels=mask.getImageData(0,0,width,height);
 grayToWhiteAlpha(pixels.data);
 if(!pixelsOnly)mask.putImageData(pixels,0,0);
 return pixels;
}
export function transportOilHeight(s:Stroke,g:ReturnType<typeof strokeGeometry>,box:RasterRegion,
 height:HTMLCanvasElement,pigment?:HTMLCanvasElement,target?:CanvasRenderingContext2D,unlit=false){
 if(!box.width||!box.height||!s.stampTip||s.transform||s.perspective||g.points.length<2)return false;
 const plan=stampPlan(s,g),dabs=oilPickupDabs(s,plan.dabs,s.oilPickup??0);
 if(!dabs.some(d=>d.level>=1/64))return false;
 const tight=oilDabBounds(s,dabs.filter(d=>d.level>=1/64),height.width,height.height);
 const x=Math.max(box.x,tight.x),y=Math.max(box.y,tight.y);
 const width=Math.min(box.x+box.width,tight.x+tight.width)-x;
 const rows=Math.min(box.y+box.height,tight.y+tight.height)-y;
 if(width<=0||rows<=0)return false;
 const mask=oilPickupContext(s,width,rows);
 const amount=drawOilPickupMask(mask,s,dabs,x,y,true);
 return dragOilRelief(s,{x,y,width,height:rows},dabs,mask,height,pigment,target,unlit,amount);
}
export function flattenOilHeight(ctx:CanvasRenderingContext2D,s:Stroke,g:ReturnType<typeof strokeGeometry>,box:RasterRegion){
 if(!box.width||!box.height||!s.stampTip||s.transform||s.perspective)return;
 if((s.impastoVersion??0)>=15){transportOilHeight(s,g,box,ctx.canvas);return;}
 const {x,y,width,height}=box;
 const dabs=oilPickupDabs(s,stampPlan(s,g).dabs,s.oilPickup??0);
 if(!dabs.some(d=>d.level>0))return;
 const mask=oilPickupContext(s,width,height),canvas=mask.canvas;
 drawOilPickupMask(mask,s,dabs,x,y);
 mask.globalCompositeOperation='source-in';
 mask.fillStyle='#000';
 mask.fillRect(0,0,width,height);
 mask.globalCompositeOperation='source-over';
 ctx.save();ctx.globalAlpha=s.opacity;ctx.globalCompositeOperation='source-atop';ctx.drawImage(canvas,x,y);ctx.restore();
}
/** The pressure-loaded pickup layer that drawOilPickup draws at box.x, box.y
 * (v8+, not flattened). The live oil worker builds it in parallel. */
export function oilPickupLayer(base:HTMLCanvasElement,s:Stroke,g:ReturnType<typeof strokeGeometry>,box:RasterRegion,baseX=0,baseY=0):HTMLCanvasElement|undefined{
 if(!s.stampTip||!box.width||!box.height)return;
 const wet=s.oilPickup??.15;
 if(!wet)return;
 if(!((s.impastoVersion??0)>=8&&!s.transform&&!s.perspective))return;
 const {x,y,width,height}=box;
 const dabs=stampPlan(s,g).dabs;
 const pickup=oilPickupDabs(s,dabs,wet);
 if(!pickup.some(d=>d.level>0))return;
 const tint=carriedOilPigment(base,s,dabs,box,baseX,baseY);
 if(!tint)return;
 const mask=oilPickupContext(s,width,height),canvas=mask.canvas;
 drawOilPickupMask(mask,s,pickup,x,y);
 mask.globalCompositeOperation='source-in';
 if((s.impastoVersion??0)>=11)mask.drawImage(tint,-(x%4),-(y%4),tint.width*4,tint.height*4);
 else mask.drawImage(tint,0,0);
 mask.globalCompositeOperation='source-over';
 return canvas;
}
/** True when drawOilPickup would draw exactly oilPickupLayer. */
export function oilPickupLayerApplies(s:Stroke,flatten=false){
 return !flatten&&(s.impastoVersion??0)>=8&&!s.transform&&!s.perspective;
}
export function drawOilPickup(ctx:CanvasRenderingContext2D,base:HTMLCanvasElement,s:Stroke,g:ReturnType<typeof strokeGeometry>,box:RasterRegion,baseX=0,baseY=0,flatten=false){
 if(!s.stampTip||!box.width||!box.height)return;
 const wet=s.oilPickup??.15;
 if(!wet)return;
 const {x,y,width,height}=box;
 if((s.impastoVersion??0)>=8&&!s.transform&&!s.perspective){
  const dabs=stampPlan(s,g).dabs;
  const pickup=oilPickupDabs(s,dabs,wet);
  if(!pickup.some(d=>d.level>0))return;
  const tint=carriedOilPigment(base,s,dabs,box,baseX,baseY);
  if(!tint)return;
  const mask=oilPickupContext(s,width,height),canvas=mask.canvas;
  drawOilPickupMask(mask,s,pickup,x,y);
  if(flatten){
   const surface=flattenSurface=fit(flattenSurface,width,height),local=surface.getContext('2d')!;
   local.clearRect(0,0,width,height);
   local.drawImage(base,baseX-x,baseY-y);
   local.globalCompositeOperation='destination-in';
   local.drawImage(canvas,0,0);
   local.globalCompositeOperation='source-over';
   ctx.save();ctx.globalCompositeOperation='source-atop';ctx.drawImage(surface,x,y);ctx.restore();
  }
  mask.globalCompositeOperation='source-in';
  if((s.impastoVersion??0)>=11)mask.drawImage(tint,-(x%4),-(y%4),tint.width*4,tint.height*4);
  else mask.drawImage(tint,0,0);
  mask.globalCompositeOperation='source-over';
  ctx.drawImage(canvas,x,y);
  return;
 }
 const buckets:StampDab[][]=Array.from({length:8},()=>[]);
 const dirs=Math.PI/4;
 for(const d of stampPlan(s,g).dabs){
  const transport=(1-(d.paintLoad??1))*(.43+.49*wet);
  if(transport<=0)continue;
  const direction=Math.round((d.heading??0)/dirs);
  buckets[(direction+8)%8].push({...d,level:d.level*oilDabCoverage(transport,s.tipSpacing??.055)});
 }
 const travel=Math.max(1,Math.min(18,s.size*.22));
 const mask=oilPickupContext(s,width,height),canvas=mask.canvas;
 for(const [index,dabs] of buckets.entries()){
  if(!dabs.length)continue;
  mask.clearRect(0,0,width,height);
  mask.save();
  const m=s.transform;
  const transformed=m?dabs.map(d=>{
   const cx=Math.cos(d.angle),cy=Math.sin(d.angle);
   return {...d,x:m[0]*d.x+m[2]*d.y+m[4],y:m[1]*d.x+m[3]*d.y+m[5],
    angle:Math.atan2(m[1]*cx+m[3]*cy,m[0]*cx+m[2]*cy),
    rx:d.rx*Math.hypot(m[0]*cx+m[2]*cy,m[1]*cx+m[3]*cy),
    ry:d.ry*Math.hypot(-m[0]*cy+m[2]*cx,-m[1]*cy+m[3]*cx)};
  }):dabs;
  stamp(mask,transformed,s.stampTip,s.stampHardness??.7,s.stampTexture??0,x,y,undefined,undefined,s);
  mask.restore();
  const angle=index*dirs,dx=Math.cos(angle)*travel,dy=Math.sin(angle)*travel;
  const offsetX=m?m[0]*dx+m[2]*dy:dx,offsetY=m?m[1]*dx+m[3]*dy:dy;
  mask.globalCompositeOperation='source-in';
  mask.drawImage(base,baseX-x+offsetX,baseY-y+offsetY);
  mask.globalCompositeOperation='source-over';
  ctx.drawImage(canvas,x,y);
 }
}
const combine=(mode:DualMode,a:number,b:number,amount:number)=>{
 let r:number;
 switch(mode){
  case 'darken':r=Math.min(a,b);break;
  case 'overlay':r=a<.5?2*a*b:1-2*(1-a)*(1-b);r=Math.min(r,a);break;
  case 'subtract':r=Math.max(0,a-b);break;
  case 'lighten':r=Math.max(a,b)*(a>0?1:0);break;
  case 'screen':r=(1-(1-a)*(1-b))*(a>0?1:0);break;
  case 'height':r=clamp((a-(1-b))*2);break;
  default:r=a*b;
 }
 return a+(r-a)*amount;
};
/** Bounds of a stamp stroke on a canvas. */
export function stampBounds(s:Stroke,width:number,height:number,g:ReturnType<typeof strokeGeometry>,plan?:StampPlan):RasterRegion{
 // Canvas rounds some rotated antialiased texels differently if the scratch
 // surface origin changes. Mouse marks retain their original raster bounds.
 const tightOilBounds=(s.impastoVersion??0)>=20||s.impastoVersion===5||(s.impastoVersion??0)>=6&&s.pressure===true;
 if(tightOilBounds&&plan&&!s.dbTip&&!s.stampTexture){
  if((s.impastoVersion??0)>=26&&plan.dabs.length===1){
   const tip=oilContactBounds(s);
   if(tip){
    const {x,y,rx,ry,angle}=plan.dabs[0],cos=Math.cos(angle),sin=Math.sin(angle);
    const corners=[tip.left,tip.right].flatMap(u=>[tip.top,tip.bottom].map(v=>({
     x:x+u*rx*cos-v*ry*sin,y:y+u*rx*sin+v*ry*cos,
    })));
    const left=Math.max(0,Math.floor(Math.min(...corners.map(p=>p.x)))-5);
    const top=Math.max(0,Math.floor(Math.min(...corners.map(p=>p.y)))-5);
    const right=Math.min(width,Math.ceil(Math.max(...corners.map(p=>p.x)))+5);
    const bottom=Math.min(height,Math.ceil(Math.max(...corners.map(p=>p.y)))+5);
    return {x:left,y:top,width:Math.max(0,right-left),height:Math.max(0,bottom-top)};
   }
  }
  const paintOnly=(s.impastoVersion??0)>=21&&plan.dabs.length>3&&
   (!oilUsesPressureLoad(s)||!s.oilPickup||plan.dabs.every(d=>(d.paintLoad??1)===1));
  return oilDabBounds(s,plan.dabs,width,height,paintOnly?.81:1);
 }
 const pad=Math.ceil(s.size*stampExtent(s)+6);let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity;
 for(const p of [...g.points,...g.cubics.flatMap(c=>[c.c1,c.c2])]){l=Math.min(l,p.x);t=Math.min(t,p.y);r=Math.max(r,p.x);b=Math.max(b,p.y);}
 if(!Number.isFinite(l))return {x:0,y:0,width:0,height:0};
 const x=Math.max(0,Math.floor(l-pad)),y=Math.max(0,Math.floor(t-pad));return {x,y,width:Math.max(0,Math.min(width,Math.ceil(r+pad))-x),height:Math.max(0,Math.min(height,Math.ceil(b+pad))-y)};
}
/** Actual oil nib extents, including the three-pixel lighting stencil. */
function oilDabBounds(s:Stroke,dabs:StampDab[],width:number,height:number,reach=1):RasterRegion{
 const flat=s.oilTip==='bristle'||s.oilTip==='flat'||(s.impastoVersion??0)>=10&&s.pressure||(s.impastoVersion??0)>=6&&s.pressure&&s.oilTip!=='filbert',pad=5;
 let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
 for(const d of dabs){
  const cos=Math.cos(d.angle),sin=Math.sin(d.angle),x1=d.rx*cos,x2=d.ry*sin,y1=d.rx*sin,y2=d.ry*cos;
  const rx=flat?Math.abs(x1)+Math.abs(x2):Math.hypot(x1,x2);
  const ry=flat?Math.abs(y1)+Math.abs(y2):Math.hypot(y1,y2);
  left=Math.min(left,d.x-rx*reach-pad);top=Math.min(top,d.y-ry*reach-pad);
  right=Math.max(right,d.x+rx*reach+pad);bottom=Math.max(bottom,d.y+ry*reach+pad);
 }
 if(!dabs.length)return {x:0,y:0,width:0,height:0};
 const x=Math.max(0,Math.floor(left)),y=Math.max(0,Math.floor(top));
 return {x,y,width:Math.max(0,Math.min(width,Math.ceil(right))-x),height:Math.max(0,Math.min(height,Math.ceil(bottom))-y)};
}
/** Draw the whole stamp stroke (colour with coverage alpha) onto ctx. */
export type StampPlan={samples:PaintSamples;dabs:StampDab[];dual:StampDab[]};
/** v0.5.290 provisional oil nib only. The nib worker paints the newest part of
 * a stroke; these carry the whole stroke's opacity and dry-bristle state into
 * that partial render. Nothing else sets them, so saved strokes, previews and
 * replays are unchanged. */
let nibHints:{alpha:number;lanes:boolean}|undefined;
export function setOilNibHints(hints?:{alpha:number;lanes:boolean}){nibHints=hints;}
/** Whole-stroke values a partial provisional render needs. */
export function oilNibHints(s:Stroke,g:ReturnType<typeof strokeGeometry>){
 const dabs=stampPlan(s,g).dabs;
 if(!dabs.length)return undefined;
 return {alpha:dabs.reduce((total,d)=>total+d.level,0)/dabs.length,lanes:dabs.some(d=>(d.paintLoad??1)<.96)};
}
/** All dabs of a stamp stroke (main and second tip). */
export function stampPlan(s:Stroke,g:ReturnType<typeof strokeGeometry>):StampPlan{
 const cached=(s.impastoVersion??0)>=21?sweptPlans.get(g):undefined;
 if(cached?.stroke===s)return cached.plan;
 const samples=paintSamples(g,.25);
 const plan={samples,dabs:stampDabs(s,samples),dual:s.dbTip?dualDabs(s,samples):[]};
 if((s.impastoVersion??0)>=21)sweptPlans.set(g,{stroke:s,plan});
 return plan;
}
const sweptPlans=new WeakMap<ReturnType<typeof strokeGeometry>,{stroke:Stroke;plan:StampPlan}>();
/** Conservative half-size of one dab on the canvas (the nib image reaches about 0.72 of rx*2). */
const dabReach=(d:StampDab)=>Math.max(Math.abs(d.rx),Math.abs(d.ry))*1.5+3;
const sameDab=(a:StampDab,b:StampDab)=>a.x===b.x&&a.y===b.y&&a.rx===b.rx&&a.ry===b.ry&&a.angle===b.angle&&a.level===b.level&&a.index===b.index;
/** Area covered by dabs that differ between two plans (undefined: nothing changed). */
export function stampChange(before:StampDab[],after:StampDab[]):RasterRegion|undefined{
 let i=0;const n=Math.min(before.length,after.length);while(i<n&&sameDab(before[i],after[i]))i++;
 let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity;
 for(const list of [before,after])for(let k=i;k<list.length;k++){const d=list[k],e=dabReach(d);l=Math.min(l,d.x-e);t=Math.min(t,d.y-e);r=Math.max(r,d.x+e);b=Math.max(b,d.y+e);}
 if(!Number.isFinite(l))return undefined;const x=Math.floor(l),y=Math.floor(t);return {x,y,width:Math.ceil(r)-x,height:Math.ceil(b)-y};
}
const touches=(d:StampDab,box:RasterRegion)=>{const e=dabReach(d);return d.x+e>=box.x&&d.x-e<=box.x+box.width&&d.y+e>=box.y&&d.y-e<=box.y+box.height;};
export function drawStampStroke(ctx:CanvasRenderingContext2D,s:Stroke,g:ReturnType<typeof strokeGeometry>,clip?:RasterRegion,given?:StampPlan,heightOnly=false,deposit=false,unlit=false,baseHeight?:HTMLCanvasElement):RasterRegion|undefined{
 // Work in document space; the context's transform is applied when drawing.
 if(s.natureVersion===1){drawNatureStroke(ctx,s,g,clip);return clip;}
 const m=ctx.getTransform(),inv=m.inverse(),corners=[[0,0],[ctx.canvas.width,0],[0,ctx.canvas.height],[ctx.canvas.width,ctx.canvas.height]].map(([x,y])=>({x:inv.a*x+inv.c*y+inv.e,y:inv.b*x+inv.d*y+inv.f}));
 const vl=Math.floor(Math.min(...corners.map(c=>c.x))),vt=Math.floor(Math.min(...corners.map(c=>c.y))),vr=Math.ceil(Math.max(...corners.map(c=>c.x))),vb=Math.ceil(Math.max(...corners.map(c=>c.y)));
 const prepared=given??((s.impastoVersion??0)>=5?stampPlan(s,g):undefined);
 // A swept footprint lies inside 81% of the dab axes; keep five pixels
 // around it for the lighting kernel. Pickup keeps its own untrimmed bounds.
 const full=(s.impastoVersion??0)>=21&&prepared&&prepared.dabs.length>3&&!s.dbTip&&!s.stampTexture
  ?oilDabBounds(s,prepared.dabs,1e7,1e7,.81):stampBounds(s,1e7,1e7,g,prepared);
 let x0=Math.max(full.x,vl),y0=Math.max(full.y,vt),x1=Math.min(full.x+full.width,vr),y1=Math.min(full.y+full.height,vb);
 // Live redraw of only the changed area: the result is per pixel the same as a full redraw.
 if(clip&&!s.impastoVersion){x0=Math.max(x0,clip.x);y0=Math.max(y0,clip.y);x1=Math.min(x1,clip.x+clip.width);y1=Math.min(y1,clip.y+clip.height);}
 const box={x:x0,y:y0,width:Math.max(0,x1-x0),height:Math.max(0,y1-y0)};
 if(!box.width||!box.height||!s.stampTip)return undefined;
 const plan=prepared??stampPlan(s,g),dabs=clip&&!s.impastoVersion?plan.dabs.filter(d=>touches(d,box)):plan.dabs,dual=clip&&!s.impastoVersion?plan.dual.filter(d=>touches(d,box)):plan.dual;
 const currentOil=(s.impastoVersion??0)>=26;
 const A=currentOil
  ?currentOilStamp=fit(currentOilStamp,box.width,box.height)
  :surfaceA=fit(surfaceA,box.width,box.height);
 const ac=A.getContext('2d',{willReadFrequently:currentOil||!!s.dbTip})!;
 ac.clearRect(0,0,box.width,box.height);
 const pressureDeposit=(deposit||heightOnly)&&oilUsesPressureLoad(s);
 const dryBristles=(s.impastoVersion??0)>=23&&pressureDeposit&&dabs.length>1;
 const coverage=pressureDeposit?dabs.map(d=>{
  const load=depositLoad(s,d);
  if(dryBristles)return {...d,level:d.level*Number(load>0)};
  const deposited=oilDabCoverage(load,(s.impastoVersion??0)>=13?stampSpacing(s):s.tipSpacing??.055);
  // A lone dab at contact uses a little more coverage than spaced dabs.
  // Without it the lightest part of the load curve rounds to zero alpha.
  const contact=(s.impastoVersion??0)>=27&&dabs.length===1?load*.30*(1-load)**2:0;
  return {...d,level:d.level*Math.max(deposited,contact)};
 }):dabs;
 if((s.impastoVersion??0)>=21&&!s.dbTip&&!coverage.some(d=>d.level>0))return box;
 const swept=(s.impastoVersion??0)>=21&&(dabs.length>3||dryBristles)
  ?new SweptOil(dabs,box,(s.impastoVersion??0)>=22,(s.impastoVersion??0)>=23?s.size*.5:undefined):undefined;
 if((s.impastoVersion??0)<24||!swept||s.dbTip)stamp(ac,coverage,s.stampTip,s.stampHardness??.7,s.stampTexture??0,box.x,box.y,undefined,undefined,s.impastoVersion?s:undefined);
 if(swept){
  const footprint=currentOil
   ?currentOilFootprint=fit(currentOilFootprint,box.width,box.height)
   :oilFootprintMask=fit(oilFootprintMask,box.width,box.height);
  const coverage=footprint.getContext('2d',{willReadFrequently:currentOil})!;
  coverage.clearRect(0,0,box.width,box.height);
  coverage.fill(swept.footprint());
  swept.chipEnds(coverage);
  const lanes=dryBristles?swept.dryLanes(nibHints?.lanes):undefined;
  if(lanes){
   const bristles=currentOil
    ?currentOilBristles=fit(currentOilBristles,box.width,box.height)
    :oilBristleMask=fit(oilBristleMask,box.width,box.height);
   const mask=bristles.getContext('2d',{willReadFrequently:currentOil})!;
   mask.clearRect(0,0,box.width,box.height);
   mask.fill(lanes);
   coverage.globalCompositeOperation='destination-in';
   coverage.drawImage(bristles,0,0);
   coverage.globalCompositeOperation='source-over';
  }
  const continuous=(s.impastoVersion??0)>=24&&!s.dbTip;
  ac.globalCompositeOperation=continuous?'source-over':'destination-in';
  if(continuous)ac.globalAlpha=nibHints?nibHints.alpha:dabs.reduce((total,d)=>total+d.level,0)/dabs.length;
  ac.drawImage(footprint,0,0);
  ac.globalAlpha=1;
  ac.globalCompositeOperation='source-over';
 }
 if(s.dbTip){
  const B=surfaceB=fit(surfaceB,box.width,box.height),bc=B.getContext('2d',{willReadFrequently:true})!;bc.clearRect(0,0,box.width,box.height);
  stamp(bc,dual,s.dbTip,s.dbHardness??.7,s.dbTexture??0,box.x,box.y,s.dbNatureTip,s.dbBitmap);
  if(!s.dbNatureTip&&!s.dbBitmap&&(s.dbTexture??0)>0)erodePaintingGrain(bc,s.dbTip,(s.dbTexture??0)*.8,box.x,box.y,box.width,box.height);
  const ai=ac.getImageData(0,0,box.width,box.height),bi=bc.getImageData(0,0,box.width,box.height),a=ai.data,b=bi.data,mode=s.dbMode??'multiply',amount=s.dbAmount??1;
  for(let i=3;i<a.length;i+=4){if(!a[i])continue;a[i]=Math.round(255*combine(mode,a[i]/255,b[i]/255,amount));}
  ac.putImageData(ai,0,0);
 }
 if((s.stampTexture??0)>0)erodePaintingGrain(ac,s.stampTip,(s.stampTexture??0)*.6,box.x,box.y,box.width,box.height);
 if(s.impastoVersion&&!unlit)shadeImpasto(ac,s,dabs,box,heightOnly,swept,baseHeight);
 else{ac.globalCompositeOperation='source-in';ac.fillStyle=s.color;ac.fillRect(0,0,box.width,box.height);ac.globalCompositeOperation='source-over';}
 if(clip&&!!s.impastoVersion){ctx.save();ctx.beginPath();ctx.rect(clip.x,clip.y,clip.width,clip.height);ctx.clip();ctx.drawImage(A,box.x,box.y);ctx.restore();}
 else ctx.drawImage(A,box.x,box.y);
 return box;
}
