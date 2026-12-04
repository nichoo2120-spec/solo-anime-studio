import type {Stroke} from '../core/model';
import {oilUsesPressureLoad} from '../core/impasto';
import {drawStroke} from './renderer';
import {compositePaintStroke,strokeRasterBounds} from './paintCompositing';
import type {RasterRegion} from './liveRaster';

const surface=()=>document.createElement('canvas');

function context(canvas:HTMLCanvasElement,width:number,height:number){
 if(canvas.width!==width)canvas.width=width;
 if(canvas.height!==height)canvas.height=height;
 const ctx=canvas.getContext('2d')!;
 ctx.clearRect(0,0,width,height);
 return ctx;
}

/** Keep a small live paint patch over the worker's last complete result.
 * The original pixels are restored before accepting another reply or saving. */
export class OilTipPreview {
 private readonly mask=surface();
 private readonly paint=surface();
 private readonly pickup=surface();
 private readonly under=surface();
 private region?:RasterRegion;
 private endpoint?:Stroke['points'][number];
 private accepted=-1;

 restore(display:HTMLCanvasElement){
  const box=this.region;
  if(!box)return;
  const ctx=display.getContext('2d')!;
  ctx.clearRect(box.x,box.y,box.width,box.height);
  ctx.drawImage(this.under,box.x,box.y);
  this.region=undefined;
  this.endpoint=undefined;
  return box;
 }

 update(display:HTMLCanvasElement,base:HTMLCanvasElement,s:Stroke,accepted:number){
  const endpoint=s.points.at(-1);
  if(this.endpoint===endpoint&&this.accepted===accepted)return;
  const old=this.restore(display);
  this.endpoint=endpoint;this.accepted=accepted;
  if(!endpoint||s.points.length<=accepted)return old;
  // Limit work even if the OS delivers many coalesced pen events together.
  const limit=Math.max(40,s.size*1.15);
  let first=s.points.length-1,travel=0;
  const flexible=(s.impastoVersion??0)>=22;
  // Keep a few settled samples behind the tip to carry the direction into the patch.
  const earliest=Math.max(0,accepted-(flexible?5:1),first-31);
  while(first>earliest&&travel<limit){
   const a=s.points[first],b=s.points[first-1];
   travel+=Math.hypot(a.x-b.x,a.y-b.y);
   first--;
  }
  const tail={...s,points:s.points.slice(first),taperStart:first?0:s.taperStart};
  const box=strokeRasterBounds(tail,display.width,display.height);
  const {x,y,width,height}=box;
  if(!width||!height)return old;
  const scale=Math.min(1,108/Math.max(width,height));
  const w=Math.ceil(width*scale),h=Math.ceil(height*scale);
  const local={...tail,size:s.size*scale,points:tail.points.map(p=>({...p,x:(p.x-x)*scale,y:(p.y-y)*scale}))};
  const mask=context(this.mask,w,h);
  // Start with the contact mask. The reduced-resolution patch can shade
  // the moving bristles without building a second height atlas on pen-down.
  const unlit=s.impastoVersion!==23&&(s.impastoVersion??0)>=20&&(!flexible||travel<Math.max(3,s.size*.14));
  drawStroke(mask,local,'final',undefined,false,true,unlit);
  const paint=context(this.paint,w,h);
  if(oilUsesPressureLoad(s)&&s.oilPickup){
   const read=context(this.pickup,w,h);
   read.drawImage(base,x,y,width,height,0,0,width*scale,height*scale);
   compositePaintStroke(paint,this.mask,local,0,0,{x:0,y:0,width:w,height:h},this.pickup);
  }else{
   paint.globalAlpha=s.opacity;
   paint.drawImage(this.mask,0,0);
   paint.globalAlpha=1;
  }
  if(flexible&&first>0&&accepted>first){
   // This patch overlaps exact paint behind the tip. Feather its artificial
   // starting cap so the overlap cannot stamp a crosswise rim onto the stroke.
   const origin=local.points[0],ahead=local.points[Math.min(3,local.points.length-1)];
   const dx=ahead.x-origin.x,dy=ahead.y-origin.y,step=Math.hypot(dx,dy);
   if(step>0){
    const span=Math.min(local.size*.30,step*1.25);
    const gradient=paint.createLinearGradient(origin.x,origin.y,origin.x+dx*span/step,origin.y+dy*span/step);
    gradient.addColorStop(0,'transparent');
    gradient.addColorStop(1,'#000');
    paint.globalCompositeOperation='destination-in';
    paint.fillStyle=gradient;
    paint.fillRect(0,0,w,h);
    paint.globalCompositeOperation='source-over';
   }
  }
  context(this.under,width,height).drawImage(display,x,y,width,height,0,0,width,height);
  display.getContext('2d')!.drawImage(this.paint,0,0,width*scale,height*scale,x,y,width,height);
  this.region=box;
  if(!old)return box;
  const left=Math.min(x,old.x),top=Math.min(y,old.y);
  return {x:left,y:top,width:Math.max(x+width,old.x+old.width)-left,height:Math.max(y+height,old.y+old.height)-top};
 }
}
