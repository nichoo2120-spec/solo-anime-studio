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
  const earliest=Math.max(0,accepted-1,first-31);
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
  drawStroke(mask,local,'final',undefined,false,true);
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
  context(this.under,width,height).drawImage(display,x,y,width,height,0,0,width,height);
  display.getContext('2d')!.drawImage(this.paint,0,0,width*scale,height*scale,x,y,width,height);
  this.region=box;
  if(!old)return box;
  const left=Math.min(x,old.x),top=Math.min(y,old.y);
  return {x:left,y:top,width:Math.max(x+width,old.x+old.width)-left,height:Math.max(y+height,old.y+old.height)-top};
 }
}
