import {drawCharacterTip,usesCharacterTip} from './characterBlend';
import {LiveNatureRaster} from './natureRaster';
import {drawStampStroke,stampBounds,stampPlan,stampChange,type StampPlan} from './stampBrush';
const clipRegion=(r:RasterRegion,w:number,h:number):RasterRegion=>{const x=Math.max(0,r.x),y=Math.max(0,r.y);return {x,y,width:Math.max(0,Math.min(w,r.x+r.width)-x),height:Math.max(0,Math.min(h,r.y+r.height)-y)};};
import {LiveDryBristleV3} from './dryBristleV3';
import {LiveDryBristleV2} from './dryBristleV2';
import {strokeRasterBounds} from './paintCompositing';
import {tintMix,MixColorRaster,mixColorChangeRegion} from './mixing';
import {LivePaintingRaster} from './LivePaintingRaster';
import type {Stroke,Point} from '../core/model';
import {drawModernStroke} from './brushRaster';
import type {Cubic} from './strokeGeometry';
import {strokeGeometry} from './strokeGeometry';
import {paintSamples} from './paintPass';
import {paintColorFilter} from './paintColorFilter';
export type RasterRegion={x:number;y:number;width:number;height:number};
const samePoint=(a:Point,b:Point)=>a.x===b.x&&a.y===b.y&&a.p===b.p&&a.v===b.v;
const sameCurve=(a:Cubic,b:Cubic)=>samePoint(a.a,b.a)&&samePoint(a.c1,b.c1)&&samePoint(a.c2,b.c2)&&samePoint(a.b,b.b);
function union(a:RasterRegion,b:RasterRegion):RasterRegion{
 if(!a.width||!a.height)return b;
 if(!b.width||!b.height)return a;
 const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
 return {x,y,width:Math.max(a.x+a.width,b.x+b.width)-x,height:Math.max(a.y+a.height,b.y+b.height)-y};
}
/** Retain unchanged pixels. Invalidate the union of the old/new curve tail,
 * including the moving end-taper footprint. Full redraw on reflow/unknown data. */
export class LiveStrokeRaster{
 private mixColors?:MixColorRaster;private mixGeometry?:ReturnType<typeof strokeGeometry>;private mixId='';
 private painting=new LivePaintingRaster();private dryV2=new LiveDryBristleV2();private dryV3=new LiveDryBristleV3();private unmixed?:LiveStrokeRaster;private mixSurface?:HTMLCanvasElement;
 private id='';private previous?:ReturnType<typeof strokeGeometry>;private hadSingle=false;
 private settled?:HTMLCanvasElement;private paintMask?:HTMLCanvasElement;private settledCurves=0;
 private filtered=false;
 private footprint?:{id:string;region:RasterRegion};
 /** Area changed on the scratch surface by the last paint. Undefined means full canvas. */
 lastRegion?:RasterRegion;
 reset(){this.natureActive=false;this.nature?.reset();this.stampRegion=undefined;this.stampPlan=undefined;this.stampCanvas=undefined;this.footprint=undefined;this.dryV2.reset();this.dryV3.reset();this.mixColors?.reset();this.mixColors=undefined;this.mixGeometry=undefined;this.mixId='';this.unmixed?.reset();this.unmixed=undefined;if(this.mixSurface)this.mixSurface.width=this.mixSurface.height=0;this.mixSurface=undefined;this.painting.reset();this.id='';this.previous=undefined;this.lastRegion=undefined;this.settledCurves=0;for(const c of [this.settled,this.paintMask])if(c)c.width=c.height=0;this.settled=this.paintMask=undefined;}
 paint(ctx:CanvasRenderingContext2D,stroke:Stroke,geometry:ReturnType<typeof strokeGeometry>){
  const pixels=this.rasterize(ctx,stroke,geometry);
  // A reflow still redraws the scratch stroke for exact pixels. Only its old
  // and new footprints can change the already-composited layer preview.
  const local=!stroke.transform&&!stroke.perspective&&!stroke.nativeMixVersion&&!stroke.mixStops?.length&&
   (stroke.engineVersion===9&&stroke.brushKind?.startsWith('graphite-')||stroke.coloringEngine===1&&stroke.brushTip==='color-soft');
  if(usesCharacterTip(stroke))return pixels;
  if(local){
   const region=strokeRasterBounds(stroke,ctx.canvas.width,ctx.canvas.height,geometry),previous=this.footprint;
   if(!this.lastRegion&&previous?.id===stroke.id)this.lastRegion=union(previous.region,region);
   this.footprint={id:stroke.id,region};
  }else this.footprint=undefined;
  return pixels;
 }
 private nature?:LiveNatureRaster;
 private natureActive=false;
 private stampRegion?:RasterRegion;
 private stampPlan?:StampPlan;
 private stampCanvas?:HTMLCanvasElement|OffscreenCanvas;
 private rasterize(ctx:CanvasRenderingContext2D,stroke:Stroke,geometry:ReturnType<typeof strokeGeometry>){
  if(usesCharacterTip(stroke)){
   const region=strokeRasterBounds(stroke,ctx.canvas.width,ctx.canvas.height,geometry);
   this.lastRegion=this.id===stroke.id&&this.footprint?union(this.footprint.region,region):region;
   const {x,y,width,height}=this.lastRegion;
   ctx.clearRect(x,y,width,height);
   drawCharacterTip(ctx,stroke,paintSamples(geometry,.4).points);
   this.id=stroke.id;this.previous=geometry;
   this.footprint={id:stroke.id,region};
   return width*height;
  }
  if(stroke.natureVersion===1){
   if(!this.natureActive){ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);this.natureActive=true;}
   this.lastRegion=(this.nature??=new LiveNatureRaster()).paint(ctx,stroke,geometry);
   this.id=stroke.id;this.previous=geometry;
   return this.lastRegion.width*this.lastRegion.height;
  }
  if(this.natureActive){this.nature?.reset();this.natureActive=false;}
  // v0.5.241 Tip shape / Dual Brush: redraw the stamp stroke over the union of
  // its old and new footprint (the stamp engine is a pure function of the path).
  if(stroke.stampVersion===1){
   const m=ctx.getTransform(),identity=m.a===1&&m.b===0&&m.c===0&&m.d===1&&m.e===0&&m.f===0;
   const plan=stampPlan(stroke,geometry);
   const now=identity?stampBounds(stroke,ctx.canvas.width,ctx.canvas.height,geometry,plan):undefined,prev=this.id===stroke.id?this.stampRegion:undefined;
   const old=this.id===stroke.id&&this.stampCanvas===ctx.canvas?this.stampPlan:undefined;this.stampCanvas=ctx.canvas;
   // Same stroke, no pen tilt: redraw only where dabs changed (exactly the same pixels as a full redraw).
   if(now&&old&&!stroke.tsTilt&&!stroke.impastoVersion){
    const a=stampChange(old.dabs,plan.dabs),b=stampChange(old.dual,plan.dual),change=a&&b?union(a,b):a??b;
    const clip=change?clipRegion(change,ctx.canvas.width,ctx.canvas.height):undefined;
    if(clip&&clip.width&&clip.height){ctx.clearRect(clip.x,clip.y,clip.width,clip.height);drawStampStroke(ctx,stroke,geometry,clip,plan);}
    this.stampRegion=now;this.stampPlan=plan;this.id=stroke.id;this.previous=geometry;this.hadSingle=!geometry.cubics.length;this.lastRegion=clip&&clip.width&&clip.height?clip:{x:0,y:0,width:0,height:0};
    return clip?clip.width*clip.height:0;
   }
   if((stroke.impastoVersion??0)>=5&&this.id!==stroke.id&&this.stampRegion&&identity){
    const oldBox=this.stampRegion;ctx.clearRect(oldBox.x,oldBox.y,oldBox.width,oldBox.height);
   }
   const region=now?(prev?union(prev,now):now):undefined;
   if(region){ctx.clearRect(region.x,region.y,region.width,region.height);}else{ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);ctx.restore();}
   drawStampStroke(ctx,stroke,geometry,undefined,plan,false,!stroke.brushBlendVersion);
   this.stampPlan=plan;this.stampRegion=now;this.id=stroke.id;this.previous=geometry;this.hadSingle=!geometry.cubics.length;this.lastRegion=region;
   return region?region.width*region.height:ctx.canvas.width*ctx.canvas.height;
  }
  if(stroke.mixStops?.length&&stroke.mixVersion===2){
   const surface=this.mixSurface??=document.createElement('canvas');if(surface.width!==ctx.canvas.width)surface.width=ctx.canvas.width;if(surface.height!==ctx.canvas.height)surface.height=ctx.canvas.height;
   const raw=this.unmixed??=new LiveStrokeRaster();raw.paint(surface.getContext('2d')!,{...stroke,mixStops:undefined},geometry);
   let dirty=raw.lastRegion;
   // Native ink redraws its full alpha path to avoid clip tessellation seams.
   // Its unchanged curve prefix still permits a cropped colour update.
   const old=this.mixGeometry;if(!dirty&&this.mixId===stroke.id&&old?.cubics.length&&geometry.cubics.length){let prefix=0;while(prefix<Math.min(old.cubics.length,geometry.cubics.length)&&sameCurve(old.cubics[prefix],geometry.cubics[prefix]))prefix++;for(const list of [old.cubics,geometry.cubics]){let i=list.length,travel=0;const span=Math.max(64,stroke.size*12)*(stroke.taperEnd??0);while(i>0&&travel<span){i--;travel+=Math.hypot(list[i].b.x-list[i].a.x,list[i].b.y-list[i].a.y);}prefix=Math.min(prefix,i);}if(prefix){let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;for(const c of [...old.cubics.slice(prefix),...geometry.cubics.slice(prefix)])for(const p of [c.a,c.c1,c.c2,c.b]){left=Math.min(left,p.x);top=Math.min(top,p.y);right=Math.max(right,p.x);bottom=Math.max(bottom,p.y);}if(Number.isFinite(left))dirty={x:Math.max(0,Math.floor(left-stroke.size)),y:Math.max(0,Math.floor(top-stroke.size)),width:Math.ceil(right-left+stroke.size*2),height:Math.ceil(bottom-top+stroke.size*2)};}}
   let region:RasterRegion|undefined;if(dirty&&this.mixId===stroke.id&&this.mixColors){const color=mixColorChangeRegion(this.mixColors.stops,stroke.mixStops,stroke.size,ctx.canvas.width,ctx.canvas.height);if(color!==undefined){const x=Math.min(dirty.x,color?.x??dirty.x),y=Math.min(dirty.y,color?.y??dirty.y),right=Math.max(dirty.x+dirty.width,color?color.x+color.width:0),bottom=Math.max(dirty.y+dirty.height,color?color.y+color.height:0);region={x,y,width:Math.max(0,Math.min(ctx.canvas.width,right)-x),height:Math.max(0,Math.min(ctx.canvas.height,bottom)-y)};}}
   if(region){ctx.clearRect(region.x,region.y,region.width,region.height);ctx.drawImage(surface,region.x,region.y,region.width,region.height,region.x,region.y,region.width,region.height);}else{ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);ctx.drawImage(surface,0,0);}
   tintMix(ctx,stroke,region,this.mixColors??=new MixColorRaster());this.mixGeometry=geometry;this.mixId=stroke.id;this.lastRegion=region??strokeRasterBounds(stroke,ctx.canvas.width,ctx.canvas.height);return this.lastRegion.width*this.lastRegion.height;
  }
  if(stroke.mixStops?.length){const surface=this.mixSurface??=document.createElement('canvas');if(surface.width!==ctx.canvas.width)surface.width=ctx.canvas.width;if(surface.height!==ctx.canvas.height)surface.height=ctx.canvas.height;const raw=this.unmixed??=new LiveStrokeRaster();raw.paint(surface.getContext('2d')!,{...stroke,mixStops:undefined},geometry);ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);ctx.drawImage(surface,0,0);tintMix(ctx,stroke);this.lastRegion=undefined;return ctx.canvas.width*ctx.canvas.height;}
  if(stroke.dryBristleVersion===3){const pixels=this.dryV3.paint(ctx,stroke,geometry);this.lastRegion=this.dryV3.lastRegion;return pixels;}
  if(stroke.dryBristleVersion===2){const pixels=this.dryV2.paint(ctx,stroke,geometry);this.lastRegion=this.dryV2.lastRegion;return pixels;}
  if(stroke.paintTipVersion===2){const pixels=this.painting.paint(ctx,stroke,geometry);this.lastRegion=this.painting.lastRegion;return pixels;}
  const old=this.previous,curves=geometry.cubics;let prefix=0;
  if(this.id===stroke.id&&old&&!this.hadSingle&&curves.length){while(prefix<Math.min(old.cubics.length,curves.length)&&sameCurve(old.cubics[prefix],curves[prefix]))prefix++;
   // Endpoint chord lengths are lower bounds on arc lengths: this conservatively
   // includes at least the entire old and new end-taper region.
   const endLength=Math.max(64,stroke.size*12)*(stroke.taperEnd??0);
   for(const list of [old.cubics,curves]){let i=list.length,travel=0;while(i>0&&travel<endLength){i--;travel+=Math.hypot(list[i].b.x-list[i].a.x,list[i].b.y-list[i].a.y);}prefix=Math.min(prefix,i);}
  }
  if(stroke.paintTipVersion===1&&old&&old.cubics.reduce((n,c)=>n+Math.hypot(c.b.x-c.a.x,c.b.y-c.a.y),0)<.5)prefix=0;
  let region:RasterRegion|undefined;
  const native=stroke.inkEdgeVersion===1||stroke.inkProfileVersion===1||stroke.paintTipVersion!==1&&((stroke.flatNibVersion===1&&!stroke.textureStrength&&!(stroke.pressure&&stroke.pressureOpacity))||(stroke.engineVersion===10&&(stroke.size>=64||['studio-ink','contour-flow'].includes(stroke.brushKind??''))&&!stroke.pressureOpacity&&!stroke.textureStrength&&['studio-ink','contour-flow','technical','eraser-hard','g-pen','mapping','brush-pen','flat'].includes(stroke.brushKind??'technical'))||!stroke.pressureOpacity&&!stroke.taperStart&&!stroke.taperEnd&&!(stroke.pressure&&stroke.pressureWidth!==false)&&!stroke.velocityTaper&&(!stroke.brushKind||stroke.brushKind==='technical'||stroke.brushKind==='eraser-hard'));
  // Both pressure nibs and ordinary ink can repaint only the changed tail.
  // Native Canvas stroke tessellation changes at clip boundaries. Redraw those
  // paths on the full scratch surface so preview and full rendering agree.
  const pencil=stroke.engineVersion===9&&!!stroke.brushKind?.startsWith('graphite-');
  // Graphite uses round contact with radius at most half the brush size.
  // Keep the same path/taper window, but avoid processing a full diameter of
  // empty paper on every side of that window.
  const compactNib=pencil||stroke.paintTipVersion!==1&&stroke.paintNibVersion===1&&['paint','marker','eraser-soft','dry-round','watercolor'].includes(stroke.brushKind??'');
  if(!native&&this.id===stroke.id&&old&&!this.hadSingle&&curves.length&&prefix>0){const points=[...old.cubics.slice(prefix),...curves.slice(prefix)].flatMap(c=>[c.a,c.c1,c.c2,c.b]),pad=stroke.size*(compactNib?.5:1)+4;if(points.length){let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;for(const p of points){minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);}const x=Math.max(0,Math.floor(minX-pad)),y=Math.max(0,Math.floor(minY-pad));region={x,y,width:Math.max(0,Math.min(ctx.canvas.width,Math.ceil(maxX+pad))-x),height:Math.max(0,Math.min(ctx.canvas.height,Math.ceil(maxY+pad))-y)};}}
  const maskedInk=stroke.engineVersion===10&&['technical','eraser-hard','g-pen','mapping','brush-pen'].includes(stroke.brushKind??'')&&(stroke.pressure&&stroke.pressureOpacity||!!stroke.textureStrength);
  const cachedMask=!stroke.inkEdgeVersion&&stroke.inkProfileVersion!==1&&(stroke.paintTipVersion===1||pencil||(maskedInk||stroke.paintNibVersion===1&&['paint','marker','eraser-soft','dry-round','dry-grain','watercolor'].includes(stroke.brushKind??''))&&stroke.size>=32)&&(!stroke.taperStart||pencil||stroke.paintTipVersion===1)&&!stroke.perspective&&!stroke.transform&&(stroke.paintTipVersion===1||pencil||!stroke.pressure||stroke.pressureWidth===false||stroke.size*(stroke.minSize??.06)>=1.5);
  if(cachedMask&&curves.length){
   const filtered=!!paintColorFilter(stroke);if(filtered!==this.filtered){for(const c of [this.settled,this.paintMask])if(c)c.width=c.height=0;this.settled=this.paintMask=undefined;this.settledCurves=0;this.filtered=filtered;}
   const settled=this.settled??=document.createElement('canvas'),mask=this.paintMask??=document.createElement('canvas');
   const reset=this.id!==stroke.id||prefix<this.settledCurves||settled.width!==ctx.canvas.width||settled.height!==ctx.canvas.height;
   if(reset){settled.width=ctx.canvas.width;settled.height=ctx.canvas.height;const sc=settled.getContext('2d',filtered?undefined:{willReadFrequently:true})!;sc.fillStyle='#000';sc.fillRect(0,0,settled.width,settled.height);this.settledCurves=0;}
   if(mask.width!==ctx.canvas.width)mask.width=ctx.canvas.width;if(mask.height!==ctx.canvas.height)mask.height=ctx.canvas.height;
   const samples=paintSamples(geometry,stroke.paintTipVersion===1?.18:pencil?.5:['dry-round','dry-grain','watercolor'].includes(stroke.brushKind??'')?.8:.18);
   const end=(n:number)=>n?samples.ends[n-1]:0;
   if(prefix>this.settledCurves){drawModernStroke(ctx,stroke,'live',geometry,undefined,{samples,from:end(this.settledCurves),to:end(prefix),mask:settled,append:true});this.settledCurves=prefix;}
   if(region)ctx.clearRect(region.x,region.y,region.width,region.height);else ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
   if(!region||region.width&&region.height)drawModernStroke(ctx,stroke,'live',geometry,region,{samples,from:end(this.settledCurves),to:samples.points.length,mask,base:settled});
  }else if(region){if(region.width&&region.height){ctx.clearRect(region.x,region.y,region.width,region.height);drawModernStroke(ctx,stroke,'live',geometry,region);}}
  else{ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);drawModernStroke(ctx,stroke,'live',geometry);}
  this.id=stroke.id;this.previous=geometry;this.hadSingle=!curves.length;this.lastRegion=region;return region?region.width*region.height:ctx.canvas.width*ctx.canvas.height;
 }
}

