import {isBrushBlendVersion} from '../core/brushBlend';
import {applyNativeBrushMix} from './nativeBrushMix';
import {applySilkBlend} from './silkBlend';
import {renderBrushBlend} from './brushBlend';
import {drawOilPickup,oilPickupLayerApplies,stampBounds,stampExtent,stampPlan,transportOilHeight} from './stampBrush';
import {oilUsesPressureLoad} from '../core/impasto';
import {applyWetSmudge} from './wetSmudge';
import {applyGentleBlend} from './gentleBlend';
import {dryRasterPadding} from '../core/dryBrush';
import {applyBristleSmudge} from './bristleSmudge';
import {applyColorSmudge} from './colorSmudge';
import {applyColorBlend} from './colorBlend';
import {projectPoint} from './perspectiveWarp';
import {preservesFlowContour,projectedFlowBounds} from './projectiveFlowInk';
import type {Stroke} from '../core/model';
import {finalGeometry} from './geometryCache';
import type {RasterRegion} from './liveRaster';
/** Bounds include pressure envelopes, wet edges and transformed control points. */
export function strokeRasterExtent(s:Stroke,g=finalGeometry(s)){
 if(s.perspective&&preservesFlowContour(s)){const b=projectedFlowBounds(s,g,s.size+8)!;return {left:Math.floor(b.left),top:Math.floor(b.top),right:Math.ceil(b.right),bottom:Math.ceil(b.bottom)};}
 let pad=(s.dryBristleVersion===1||s.dryBristleVersion===2||s.dryBristleVersion===3)?dryRasterPadding(s):s.stampVersion===1?s.size*stampExtent(s)+8:s.brushKind==='airbrush'?s.size*1.4+9:s.size+8;let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
 for(const p of [...g.points,...g.cubics.flatMap(c=>[c.c1,c.c2])]){left=Math.min(left,p.x);top=Math.min(top,p.y);right=Math.max(right,p.x);bottom=Math.max(bottom,p.y);}
 if(s.transform||s.perspective){const [a,b,c,d,e,f]=s.transform??[1,0,0,1,0,0],trace=a*a+b*b+c*c+d*d,det=a*d-b*c;pad*=Math.max(1,Math.sqrt((trace+Math.sqrt(Math.max(0,trace*trace-4*det*det)))*.5));const corners=[{x:left,y:top},{x:right,y:top},{x:left,y:bottom},{x:right,y:bottom}].map(p=>s.perspective?projectPoint(p,s.perspective):({x:a*p.x+c*p.y+e,y:b*p.x+d*p.y+f}));left=Math.min(...corners.map(p=>p.x));right=Math.max(...corners.map(p=>p.x));top=Math.min(...corners.map(p=>p.y));bottom=Math.max(...corners.map(p=>p.y));}
 return {left:Math.floor(left-pad),top:Math.floor(top-pad),right:Math.ceil(right+pad),bottom:Math.ceil(bottom+pad)};
}
export function strokeRasterBounds(s:Stroke,width:number,height:number,g=finalGeometry(s)):RasterRegion{
 if((s.impastoVersion??0)>=20&&!s.transform&&!s.perspective&&!s.dbTip&&!s.stampTexture)
  return stampBounds(s,width,height,g,stampPlan(s,g));
 const {left,top,right,bottom}=strokeRasterExtent(s,g);
 const x=Math.max(0,Math.min(width,left)),y=Math.max(0,Math.min(height,top));
 return {x,y,width:Math.max(0,Math.min(width,right)-x),height:Math.max(0,Math.min(height,bottom)-y)};
}
/** The layer boundary owns opacity. New watercolor modes never alter coverage
 * inside a stroke. Historical strokes and ordinary brushes use Canvas unchanged. */
let oilPickupSurface:HTMLCanvasElement|undefined;
export function compositePaintStroke(ctx:CanvasRenderingContext2D,source:HTMLCanvasElement,s:Stroke,sourceX=0,sourceY=0,region?:RasterRegion,blendBase?:HTMLCanvasElement,unlitOil?:HTMLCanvasElement,oilHeight?:HTMLCanvasElement,pigmentOnly=false,resolvedGeometry?:ReturnType<typeof finalGeometry>,pickupLayer?:{base:HTMLCanvasElement;image?:CanvasImageSource}){
 // v0.5.238 Silk Blend: new strokes only; every other stroke takes its old path.
 if((s.silkBlendVersion===1||s.silkBlendVersion===2)&&s.tool==='brush'){applySilkBlend(ctx,source,s,sourceX,sourceY,region,blendBase,true);return;}
 // v0.5.240 Blend mode on any paint brush: the stroke raster is only a mask.
 if(isBrushBlendVersion(s.brushBlendVersion)&&s.tool==='brush'){
  const read=((s.brushBlendVersion??0)>=7)?blendBase?.getContext('2d')??undefined:undefined;
  renderBrushBlend(ctx,source,s,sourceX,sourceY,read);
  return;
 }
 if(oilUsesPressureLoad(s)){
  const geometry=resolvedGeometry??finalGeometry(s),box=region??strokeRasterBounds(s,ctx.canvas.width,ctx.canvas.height,geometry);
  ctx.save();ctx.globalAlpha=s.opacity;ctx.globalCompositeOperation='source-over';
  const transported=(s.impastoVersion??0)>=15&&oilHeight&&
   transportOilHeight(s,geometry,box,oilHeight,unlitOil??blendBase??ctx.canvas,ctx,pigmentOnly);
  if(transported){ /* The transported material is already composited. */ }
  else if(unlitOil){
   // v0.5.292: a pickup layer built in parallel from the same inputs.
   if(pickupLayer?.base===unlitOil&&oilPickupLayerApplies(s,(s.impastoVersion??0)<15)){if(pickupLayer.image&&box.width&&box.height)ctx.drawImage(pickupLayer.image,box.x,box.y);}
   else drawOilPickup(ctx,unlitOil,s,geometry,box,0,0,(s.impastoVersion??0)<15);
  }
  else if(blendBase){
   if(pickupLayer?.base===blendBase&&oilPickupLayerApplies(s)){if(pickupLayer.image&&box.width&&box.height)ctx.drawImage(pickupLayer.image,box.x,box.y);}
   else drawOilPickup(ctx,blendBase,s,geometry,box);
  }
  else if((s.oilPickup??0)>0&&box.width&&box.height){
   const sample=oilPickupSurface??=document.createElement('canvas');
   // Gutter includes the pigment sampled behind the nib.
   const pad=20,left=Math.max(0,box.x-pad),top=Math.max(0,box.y-pad);
   const right=Math.min(ctx.canvas.width,box.x+box.width+pad),bottom=Math.min(ctx.canvas.height,box.y+box.height+pad);
   const w=right-left,h=bottom-top;
   if(sample.width!==w)sample.width=w;if(sample.height!==h)sample.height=h;
   const sc=sample.getContext('2d')!;sc.clearRect(0,0,w,h);
   sc.drawImage(ctx.canvas,left,top,w,h,0,0,w,h);
   drawOilPickup(ctx,sample,s,geometry,box,left,top);
  }
  if(box.width&&box.height)ctx.drawImage(source,box.x-sourceX,box.y-sourceY,box.width,box.height,box.x,box.y,box.width,box.height);
  ctx.restore();return;
 }
 if((s.impastoVersion??0)>=2&&(s.impastoVersion??0)<20&&(s.oilPickup??0)>0){
  const box=region??strokeRasterBounds(s,ctx.canvas.width,ctx.canvas.height);
  const {x,y,width:w,height:h}=box;
  if(!w||!h)return;
  const lifted=oilPickupSurface??=document.createElement('canvas');
  if(lifted.width!==w)lifted.width=w;if(lifted.height!==h)lifted.height=h;
  const lc=lifted.getContext('2d')!;
  lc.clearRect(0,0,w,h);
  lc.drawImage(source,x-sourceX,y-sourceY,w,h,0,0,w,h);
  const first=s.points[0],last=s.points.at(-1)??first;
  const dx=last.x-first.x,dy=last.y-first.y,length=Math.hypot(dx,dy)||1;
  const travel=Math.min(8,s.size*.032,length);
  lc.save();lc.globalAlpha=(s.oilPickup??0)*.72;lc.globalCompositeOperation='source-atop';
  lc.drawImage(blendBase??ctx.canvas,-x+travel*dx/length,-y+travel*dy/length);lc.restore();
  ctx.save();ctx.globalAlpha=s.opacity;ctx.globalCompositeOperation='source-over';
  ctx.drawImage(lifted,x,y);ctx.restore();
  return;
 }
 if(!!s.nativeMixVersion&&s.tool==='brush'){applyNativeBrushMix(ctx,source,s,sourceX,sourceY,region??strokeRasterBounds(s,ctx.canvas.width,ctx.canvas.height),blendBase);return;}
 if(s.smudgeVersion===3&&s.coloringEngine===1&&s.brushTip==='color-blender'&&s.tool!=='eraser'){applyGentleBlend(ctx,source,s,sourceX,sourceY,region??strokeRasterBounds(s,ctx.canvas.width,ctx.canvas.height),blendBase);return;}
 if(s.smudgeVersion===2&&s.coloringEngine===1&&s.brushTip==='color-blender'&&s.tool!=='eraser'){applyWetSmudge(ctx,source,s,sourceX,sourceY,region??strokeRasterBounds(s,ctx.canvas.width,ctx.canvas.height),blendBase);return;}
 if(s.coloringEngine===1&&s.brushTip==='color-blender'&&s.tool!=='eraser'){(s.coloringAppearanceVersion===3?applyBristleSmudge:s.coloringAppearanceVersion===2?applyColorSmudge:applyColorBlend)(ctx,source,s,sourceX,sourceY,region??strokeRasterBounds(s,ctx.canvas.width,ctx.canvas.height),blendBase);return;}
 if(s.tool==='eraser'||s.watercolorEngine!==1||!s.watercolorMode||s.watercolorMode==='glaze'){
  ctx.save();ctx.globalCompositeOperation=s.tool==='eraser'?'destination-out':'source-over';ctx.globalAlpha=s.opacity;
  if(region){const r=region;if(r.width&&r.height)ctx.drawImage(source,r.x-sourceX,r.y-sourceY,r.width,r.height,r.x,r.y,r.width,r.height);}else ctx.drawImage(source,sourceX,sourceY);ctx.restore();return;
 }
 const r=region??strokeRasterBounds(s,ctx.canvas.width,ctx.canvas.height),x=Math.max(r.x,sourceX),y=Math.max(r.y,sourceY),right=Math.min(r.x+r.width,sourceX+source.width,ctx.canvas.width),bottom=Math.min(r.y+r.height,sourceY+source.height,ctx.canvas.height),w=right-x,h=bottom-y;
 if(w<=0||h<=0||s.opacity<=0)return;
 const src=source.getContext('2d')!.getImageData(x-sourceX,y-sourceY,w,h).data,dest=ctx.getImageData(x,y,w,h),data=dest.data,wet=Math.max(0,Math.min(1,s.waterAmount??.4));
 for(let i=0;i<data.length;i+=4){const a=src[i+3]/255*s.opacity;if(a<=0)continue;const d=data[i+3]/255;
  if(d===0){data[i]=src[i];data[i+1]=src[i+1];data[i+2]=src[i+2];data[i+3]=Math.round(a*255);continue;}
  const union=d+a*(1-d),same=(data[i]-src[i])**2+(data[i+1]-src[i+1])**2+(data[i+2]-src[i+2])**2<=144;
  if(s.watercolorMode==='even'&&!same){for(let j=0;j<3;j++)data[i+j]=Math.round((src[i+j]*a+data[i+j]*d*(1-a))/union);data[i+3]=Math.round(union*255);continue;}
  const coverage=s.watercolorMode==='even'?Math.max(d,a):Math.max(d,a)+(union-Math.max(d,a))*(.12+.35*(1-wet));
  const t=a/(a+d);for(let j=0;j<3;j++)data[i+j]=Math.round(data[i+j]+(src[i+j]-data[i+j])*t);data[i+3]=Math.round(coverage*255);
 }
 ctx.putImageData(dest,x,y);
}
