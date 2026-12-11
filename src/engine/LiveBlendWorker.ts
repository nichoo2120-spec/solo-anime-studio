import type {ImpastoControls} from '../core/impasto';
import {oilHeightTiles} from './oilHeightTiles';
import {oilHardwareUnavailable} from './oilLightV24';
import {OilTipPreview} from './OilTipPreview';
import {OilNibOverlay} from './OilNibOverlay';
import {drawStroke} from './renderer';
import {compositePaintStroke,strokeRasterBounds} from './paintCompositing';
import {mixerGpuAvailable} from './gpuMixer';
import {MixerPreview} from './mixerPreview';
import {isBrushBlendVersion} from '../core/brushBlend';
import type {BlendSampleSource} from './brushBlend';
import type {Layer,Operation,Point,Project,Stroke} from '../core/model';
import type {RasterRegion} from './liveRaster';
const canvas=(width:number,height:number)=>{const c=document.createElement('canvas');c.width=width;c.height=height;return c;};
const samePoint=(a:Point|undefined,b:Point|undefined)=>!!a&&!!b&&a.x===b.x&&a.y===b.y&&a.p===b.p&&a.v===b.v;
export const workerOilEligible=(s:Pick<Stroke,'tool'|'impastoVersion'|'brushBlendVersion'|'silkBlendVersion'>)=>
 s.tool==='brush'&&(s.impastoVersion??0)>=18&&!s.brushBlendVersion&&!s.silkBlendVersion;
type OilMaterial=[HTMLCanvasElement?,HTMLCanvasElement?];
export type OilLayerHistory={key:string;retain:number;operations:Operation[];pickup:boolean};
export const workerBlendEligible=(s:Pick<Stroke,'tool'|'coloringEngine'|'coloringAppearanceVersion'|'smudgeVersion'|'brushTip'|'nativeMixVersion'|'paintTipVersion'|'dryBristleVersion'|'silkBlendVersion'|'brushBlendVersion'|'impastoVersion'>)=>s.tool!=='eraser'&&(workerOilEligible(s)||isBrushBlendVersion(s.brushBlendVersion)||s.silkBlendVersion===1||s.silkBlendVersion===2||(s.paintTipVersion===2||s.dryBristleVersion===3)&&s.brushTip!=='color-blender'||!!s.nativeMixVersion||(s.coloringEngine===1&&s.brushTip==='color-blender'&&(s.coloringAppearanceVersion===3||s.smudgeVersion===2)));
export type NativeMixSeed={mask:HTMLCanvasElement;paint:HTMLCanvasElement;box:{x:number;y:number;w:number;h:number};tiles:Map<string,{x:number;y:number;w:number;h:number}>};
export type BlendBaseline={pixels:Uint8ClampedArray;region:RasterRegion;seed?:NativeMixSeed};
export type BlendDelta={mask:HTMLCanvasElement;patch:HTMLCanvasElement;tiles:Map<string,{x:number;y:number;w:number;h:number}>;revision:number;final?:boolean;group?:BlendBaseline;support?:RasterRegion;dirty?:RasterRegion;box?:{x:number;y:number;w:number;h:number}};
type Reply={oilWarmFailed?:true;oilPixels?:ImageData;unchanged?:true;maskData?:Uint8ClampedArray;paintData?:Uint8ClampedArray;token:number;serial:number;deltaMask?:ImageBitmap;deltaPaint?:ImageBitmap;tiles?:{x:number;y:number;w:number;h:number}[];support?:RasterRegion;bitmap?:ImageBitmap;region?:RasterRegion;final?:boolean;error?:string};
type Job={token:number;id:string;ownershipBase?:BlendBaseline;source:HTMLCanvasElement;signature:string;blankOil:boolean;ready:boolean;inFlight:boolean;finalSerial?:number;pendingOilPatch?:{bitmap?:ImageBitmap;oilPixels?:ImageData;region:RasterRegion};queued?:{stroke:Stroke;final:boolean};geometry?:unknown;pointsRef?:Point[];pointCount:number;bitmapSent?:boolean;lastPoint?:Point;oilTip?:OilTipPreview;oilNib?:boolean;oilSamples?:number;oilFinal?:Stroke;sentOilPoints?:string;shownOilPoints?:string;initialOilBounds?:RasterRegion;initialOilContact?:HTMLCanvasElement;initialOilPreviewOnly?:boolean;settleOilOnReply?:boolean;lastOilUpdate?:number;oilUpdateTimer?:ReturnType<typeof setTimeout>;resolve?:(surface:HTMLCanvasElement|undefined)=>void;timer?:ReturnType<typeof setTimeout>};

/** Keep the existing browser Canvas pigment calculations off the input thread.
 * One update is in flight; newer input coalesces instead of building a backlog.
 * Canonical export/reload stays synchronous and never receives provisional data. */
export class LiveBlendWorker{
 private worker?:Worker;private job?:Job;private token=0;private serial=0;private failed=false;private failures=0;private retryAfter=0;
 private surface=canvas(1,1);private surfaceReadback=false;
 private mixerPreview?:MixerPreview;
 /** v0.5.290: provisional paint under the pen while a long exact oil render catches up. */
 private nib:OilNibOverlay;
 // A stroke that starts while the previous oil stroke is still being finished
 // has no exact job yet. This overlay keeps its paint visible until it does.
 private queuedNib:OilNibOverlay;
 // Map order is the paint order. The exact layer never receives these overlays.
 private releasedOil=new Map<Stroke,{project:string;layer:string;index:number;queued?:OilNibOverlay}>();
 retainOil(stroke:Stroke,project:string,layer:Layer){
  if((stroke.impastoVersion??0)<24||stroke.transform||stroke.perspective)return;
  if(!this.job&&!this.queuedNib.holds(stroke.id))return;
  const queued=this.job?.id===stroke.id?undefined:this.queuedNib;
  if(queued)this.queuedNib=queued.fork();
  const index=layer.operations.length-1;
  this.releasedOil.set(stroke,{project,layer:layer.id,index,queued});
 }
 releaseOil(stroke:Stroke){
  this.releasedOil.get(stroke)?.queued?.dispose();
  this.releasedOil.delete(stroke);
 }
 drawReleasedOil(ctx:CanvasRenderingContext2D,layer:Layer,p:Project){
  for(const [stroke,entry] of this.releasedOil){
   if(entry.project!==p.id||entry.layer!==layer.id||layer.operations[entry.index]!==stroke)continue;
   if(entry.queued){
    entry.queued.update(stroke,0,p.width,p.height);
    entry.queued.draw(ctx);
   }else this.drawOilNib(ctx,stroke);
  }
 }
 private oilHistory?:{key:string;operations:Operation[]};
 private emptyOilHeight?:HTMLCanvasElement;
 get presentedMixerSamples(){return this.mixerPreview?.presentedSamples??0;}
 private dirty?:RasterRegion;private delta?:BlendDelta;
 /** v0.5.240 Blend mode "All layers": page snapshot taken at pen-down. */
 blendSample?:BlendSampleSource;
 constructor(private readonly request:()=>void){this.nib=new OilNibOverlay(request);this.queuedNib=new OilNibOverlay(request);}
 warm(){
  if(this.worker||this.failed||typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined'||typeof createImageBitmap==='undefined')return;
  try{const w=this.worker=new Worker(new URL('./liveBlend.worker.ts',import.meta.url),{type:'module'});w.onmessage=e=>this.receive(e.data);w.onerror=e=>{e.preventDefault();this.fail();};w.onmessageerror=()=>this.fail();}catch{this.fail();}
 }
 warmOil(controls:ImpastoControls){
  const {impastoVersion,oilTip,oilSoftness,oilBristles}=controls;
  this.worker?.postMessage({kind:'warm-oil',currentOilCpu:(impastoVersion??0)>=26&&oilHardwareUnavailable(),oilControls:{impastoVersion,oilTip,oilSoftness,oilBristles}});
  if((impastoVersion??0)>=24&&this.worker){this.nib.warm(controls);this.queuedNib.warm(controls);}
 }
 /** v0.5.293: replay a layer's oil material in the worker while no stroke is
  * running, using the same history rules as a stroke begin, so pen-down does
  * not wait for it. The worker keeps comparing operations by identity, so any
  * edit, undo or layer switch is replayed exactly as it would be at begin. */
 warmOilHistory(layer:Layer,project:Project,pickup:boolean){
  if(!this.worker||this.failed||this.job||!layer.operations.length)return false;
  if(!layer.operations.every(op=>op.kind==='stroke'&&(op.impastoVersion??0)>=24&&!op.brushBlendVersion&&!op.silkBlendVersion&&!op.inShot&&!op.inPreviousStage))return false;
  const operations=layer.operations,key=JSON.stringify([project.id,layer.id,project.width,project.height]);
  const previous=this.oilHistory?.key===key?this.oilHistory.operations:undefined;
  let retain=0;
  if(previous)while(retain<operations.length&&operations[retain]===previous[retain])retain++;
  const warmed=this.oilWarm?.key===key&&this.oilWarm.operations===operations&&(this.oilWarm.pickup||!pickup);
  if(warmed&&previous===operations)return false;
  this.worker.postMessage({kind:'oil-warm-history',width:project.width,height:project.height,oilHistory:{key,retain,operations:operations.slice(retain),pickup}});
  this.oilHistory={key,operations};this.oilWarm={key,operations,pickup};
  return true;
 }
 private oilWarm?:{key:string;operations:Operation[];pickup:boolean};
 get busy(){return !!this.job;}
 available(){return !!this.worker&&!this.failed;}
 private fail(){this.failures++;this.retryAfter=performance.now()+(this.failures>=2?30_000:0);this.failed=true;this.worker?.terminate();this.worker=undefined;this.cancel();this.request();}
 /** A hung worker must not disable Mix for the remainder of the application.
  * Retry on a new pen gesture, with a cooldown after repeated failures to avoid
  * repeatedly spawning a broken worker during the same editing session. */
 retryForNewGesture(){if(!this.failed||performance.now()<this.retryAfter)return;this.failed=false;this.warm();}
 initialOilContact(s:Stroke){
  const job=this.job;
  return job?.id===s.id&&job.initialOilContact&&job.initialOilBounds&&!(job.initialOilPreviewOnly&&this.nib.visible)
   ?{canvas:job.initialOilContact,bounds:job.initialOilBounds}:undefined;
 }
 /** Draw the provisional oil nib for this stroke over its layer, if one is showing. */
 drawOilNib(ctx:CanvasRenderingContext2D,s:Stroke){
  const j=this.job;
  if(j?.oilNib&&j.id===s.id){
   // After pen-up the nib keeps covering the release samples until the
   // exact stroke is resolved.
   if(j.resolve)this.nib.update(s,j.oilSamples??0,j.source.width,j.source.height);
   if(j.resolve&&j.initialOilPreviewOnly&&!this.nib.visible&&j.initialOilContact&&j.initialOilBounds){
    const {x,y,width,height}=j.initialOilBounds;
    ctx.drawImage(j.initialOilContact,x,y,width,height);
   }
   this.nib.draw(ctx);
  }else if(this.queuedNib.holds(s.id))this.queuedNib.draw(ctx);
 }
 /** Show a new oil stroke that is waiting for the previous stroke to finish. */
 drawQueuedOilNib(ctx:CanvasRenderingContext2D,s:Stroke,width:number,height:number){
  if(this.job?.id===s.id||(s.impastoVersion??0)<24||s.transform||s.perspective)return;
  this.queuedNib.update(s,0,width,height);
  this.queuedNib.draw(ctx);
 }
 deltaFor(s:Stroke){return this.job?.id===s.id?this.delta:undefined;}
 cancel(reuseSurfaces=false){if(!reuseSurfaces)this.oilHistory=undefined;if(this.delta){this.delta.mask.width=this.delta.mask.height=this.delta.patch.width=this.delta.patch.height=0;this.delta=undefined;}const j=this.job;if(j){if(j.timer)clearTimeout(j.timer);if(j.oilUpdateTimer)clearTimeout(j.oilUpdateTimer);j.pendingOilPatch?.bitmap?.close();if(j.oilNib)this.nib.reset();j.resolve?.(undefined);}this.job=undefined;this.mixerPreview=undefined;this.dirty=undefined;this.token++;this.worker?.postMessage({kind:'cancel',token:this.token,reuseSurfaces});this.surface.width=this.surface.height=0;}
 dispose(){for(const stroke of this.releasedOil.keys())this.releaseOil(stroke);this.cancel();this.nib.dispose();this.queuedNib.dispose();this.worker?.terminate();this.worker=undefined;}
 matches(s:Stroke,source:HTMLCanvasElement){return !!this.job&&this.job.id===s.id&&this.job.source===source&&!this.failed;}
 takeRegion(s:Stroke){if(this.job?.id!==s.id)return undefined;const r=this.dirty??{x:0,y:0,width:0,height:0};this.dirty=undefined;
  const tip=this.updateOilTip(s)??this.mixerPreview?.bounds(s);if(!tip)return r;if(!r.width)return tip;
  const x=Math.min(r.x,tip.x),y=Math.min(r.y,tip.y);
  return {x,y,width:Math.max(r.x+r.width,tip.x+tip.width)-x,height:Math.max(r.y+r.height,tip.y+tip.height)-y};}
 /** Only shortcut proven clear contacts. The pen handler must never rebuild a
  * long layer history to decide whether a dab needs the existing material. */
 private clearOilContact(layer:Layer,bounds:RasterRegion,width:number,height:number){
  const operations=layer.operations;
  if(operations.length>12)return false;
  const margin=24; // Include the gutter used for pigment pickup behind the nib.
  return operations.every(op=>{
   if(op.kind!=='stroke'||op.stampVersion!==1||op.points.length>96||
      op.transform||op.perspective||op.worldStroke||op.dbTip||op.stampTexture)return false;
   const prior=strokeRasterBounds(op,width,height);
   return prior.x+prior.width+margin<=bounds.x||bounds.x+bounds.width+margin<=prior.x||
    prior.y+prior.height+margin<=bounds.y||bounds.y+bounds.height+margin<=prior.y;
  });
 }
 preview(s:Stroke,source:HTMLCanvasElement,geometry:unknown,nativeDelta=false,ownershipBase?:BlendBaseline,oilMaterial?:()=>OilMaterial,emptyLayer=false,oilLayer?:{layer:Layer;project:Project}){
  this.warm();if(!this.worker||this.failed||!workerBlendEligible(s))return undefined;
  const oil=workerOilEligible(s),blankOil=oil&&(s.impastoVersion??0)>=24&&emptyLayer;
  if(oil){nativeDelta=false;ownershipBase=undefined;}
  const bitmap=s.nature?.bitmap;
  const signature=JSON.stringify({...s,points:undefined,mixStops:undefined,
   ...(bitmap?{nature:{...s.nature,bitmap:{...bitmap,tips:bitmap.tips.map(t=>t.id),grain:bitmap.grain?.id}}}:{}),
   ...(s.dbBitmap?{dbBitmap:s.dbBitmap.id}:{}),
  });
  if(!this.job||this.job.id!==s.id||this.job.source!==source||this.job.signature!==signature||this.job.ownershipBase!==ownershipBase){
   this.cancel(true);const token=++this.token,j:Job={token,id:s.id,ownershipBase,source,signature,blankOil,ready:false,inFlight:false,pointCount:0};this.job=j;
   const readFrequently=nativeDelta||oil&&(s.impastoVersion??0)>=26;
   if(this.surfaceReadback!==readFrequently){this.surface=canvas(1,1);this.surfaceReadback=readFrequently;}
   const directMixer=(s.brushBlendVersion??0)>=10&&!nativeDelta&&!s.nativeMixVersion;
   const cpuMixer=directMixer&&s.brushBlendVersion===11&&s.size>=150&&!mixerGpuAvailable();
   if(directMixer&&!cpuMixer){
    this.mixerPreview=new MixerPreview(source);
    return this.paintMixer(s,source);
   }
   const deltaPixels=ownershipBase?.pixels.slice();
   if(nativeDelta){const seed=ownershipBase?.seed;this.delta={mask:canvas(source.width,source.height),patch:canvas(source.width,source.height),tiles:new Map(seed?.tiles),revision:0,group:ownershipBase,box:seed?.box};if(seed){this.delta.mask.getContext('2d')!.drawImage(seed.mask,seed.box.x,seed.box.y);this.delta.patch.getContext('2d')!.drawImage(seed.paint,seed.box.x,seed.box.y);}}
   this.surface.width=source.width;this.surface.height=source.height;const display=this.surface.getContext('2d',{willReadFrequently:readFrequently})!;
   if(cpuMixer&&s.points.length===1){
    const first=new MixerPreview(source);
    display.drawImage(first.paint(s,source),0,0);
    this.dirty=first.region;
    j.geometry=geometry;
   }else if(!blankOil)display.drawImage(source,0,0);
   if(oil){
    if((s.impastoVersion??0)>=19&&(s.impastoVersion??0)<24)j.oilTip=new OilTipPreview();
    else if((s.impastoVersion??0)>=24&&!s.transform&&!s.perspective){
     j.oilNib=true;this.nib.reset();
     // Keep the paint that was shown while this stroke waited for its job.
     const retained=this.releasedOil.get(s);
     if(retained?.queued){retained.queued.transferTo(this.nib);retained.queued=undefined;}
     else if(this.queuedNib.holds(s.id)){const shown=this.nib;this.nib=this.queuedNib;this.queuedNib=shown;}
    }
    let history:OilLayerHistory|undefined;
    if((s.impastoVersion??0)>=25&&!blankOil&&oilLayer&&oilLayer.layer.operations.every(op=>
     op.kind==='stroke'&&(op.impastoVersion??0)>=24&&!op.brushBlendVersion&&!op.silkBlendVersion&&!op.inShot&&!op.inPreviousStage
    )){
     const operations=oilLayer.layer.operations,key=JSON.stringify([oilLayer.project.id,oilLayer.layer.id,source.width,source.height]);
     const previous=this.oilHistory?.key===key?this.oilHistory.operations:undefined;
     let retain=0;
     if(previous)while(retain<operations.length&&operations[retain]===previous[retain])retain++;
     history={key,retain,operations:operations.slice(retain),pickup:!!(s.pressure&&s.oilPressureLoad!==false&&s.oilPickup)};
    }
    const [pigment,height]=history||blankOil&&(s.impastoVersion??0)>=26?[]:oilMaterial?.()??[];
    if(j.oilTip){
     this.dirty=this.updateOilTip(s);
    }else if(s.points.length===1){
     const bounds=strokeRasterBounds(s,source.width,source.height);
     if(bounds.width&&bounds.height){
      const clearContact=(s.impastoVersion??0)>=26&&
       (blankOil||history&&oilLayer&&this.clearOilContact(oilLayer.layer,bounds,source.width,source.height));
      if(clearContact){
       // Large CPU contacts use a smaller display patch. The exact worker
       // still paints the original stroke, including single-point taps.
       const scale=blankOil&&s.size>=300&&oilHardwareUnavailable()?100/s.size:1;
       const patch=canvas(Math.ceil(bounds.width*scale),Math.ceil(bounds.height*scale));
       const ctx=patch.getContext('2d',{willReadFrequently:true})!;
       ctx.globalAlpha=s.opacity;
       const point=s.points[0];
       const contact=scale===1?s:{...s,size:s.size*scale,points:[{...point,x:(point.x-bounds.x)*scale,y:(point.y-bounds.y)*scale}]};
       if(scale===1)ctx.translate(-bounds.x,-bounds.y);
       const baseHeight=blankOil?undefined:(this.emptyOilHeight??=canvas(1,1));
       drawStroke(ctx,contact,'final',undefined,false,true,false,baseHeight);
       j.initialOilContact=patch;
       j.initialOilPreviewOnly=scale!==1;
       j.initialOilBounds=bounds;
      }else if(!history){
       const mask=canvas(bounds.width,bounds.height),maskContext=mask.getContext('2d')!;
       maskContext.translate(-bounds.x,-bounds.y);
       drawStroke(maskContext,s,'final',undefined,false,true,false,(s.impastoVersion??0)>=24?height:undefined);
       if(blankOil){display.globalAlpha=s.opacity;display.drawImage(mask,bounds.x,bounds.y);display.globalAlpha=1;}
       else compositePaintStroke(display,mask,s,bounds.x,bounds.y,bounds,source,pigment,height);
      }
      if(!history||j.initialOilContact)this.dirty=bounds;
      if(blankOil)j.initialOilBounds=bounds;
     }
     if(blankOil&&!j.initialOilPreviewOnly)j.shownOilPoints=JSON.stringify(s.points);
     if((s.impastoVersion??0)<24||blankOil&&!j.initialOilPreviewOnly)j.geometry=geometry;
    }
    if(blankOil){
     this.worker.postMessage({kind:'begin',token,width:source.width,height:source.height,blankOil:true,currentOilCpu:(s.impastoVersion??0)>=26&&oilHardwareUnavailable()});
     j.ready=true;
     this.submit(s,geometry);
     return this.surface;
    }
    const prepare=()=>{
     if(this.job!==j)return;
     const a=pigment?createImageBitmap(pigment):undefined,b=height?createImageBitmap(height):undefined;
     void Promise.allSettled([createImageBitmap(source),a,b]).then(results=>{
      const images=results.map(r=>r.status==='fulfilled'?r.value:undefined);
      if(this.job!==j||results.some(r=>r.status==='rejected')){
       for(const image of images)image?.close();
       if(this.job===j)this.fail();
       return;
      }
      const [base,oilPigment,oilHeight]=images;
      const oilFloat=(s.impastoVersion??0)>=24&&height?oilHeightTiles(height)?.snapshot():undefined;
      this.worker!.postMessage({kind:'begin',token,width:source.width,height:source.height,base,oilPigment,oilHeight,oilFloat,oilHistory:history,currentOilCpu:(s.impastoVersion??0)>=26&&oilHardwareUnavailable()},images.filter(Boolean) as ImageBitmap[]);
      if(history&&oilLayer)this.oilHistory={key:history.key,operations:oilLayer.layer.operations};
      j.ready=true;this.flush(j);
     }).catch(()=>{if(this.job===j)this.fail();});
    };
    // A large native-layer snapshot can take a few milliseconds. Present the
    // initial tip before asking the browser to copy the base into the worker.
    this.submit(s,geometry);
    if((s.impastoVersion??0)>=26||(s.impastoVersion??0)>=21&&s.size>=300)setTimeout(prepare,0);
    else prepare();
    return this.surface;
   }
   // Native ownership already has exact pixels; pass them directly. Other
   // blend modes retain their existing bitmap setup and readback behavior.
   const begin=(bitmap?:ImageBitmap)=>{if(this.job!==j){bitmap?.close();return;}this.worker!.postMessage({kind:'begin',token,width:source.width,height:source.height,base:bitmap,readFrequently:!cpuMixer&&!s.nativeMixVersion,nativeDelta,deltaPixels,deltaRegion:ownershipBase?.region,seeded:!!ownershipBase?.seed,compactReplies:nativeDelta,blendSample:isBrushBlendVersion(s.brushBlendVersion)&&s.bbSample==='all'?this.blendSample:undefined},[...(bitmap?[bitmap]:[]),...(deltaPixels?[deltaPixels.buffer as ArrayBuffer]:[])]);j.ready=true;this.flush(j);};createImageBitmap(source).then(begin).catch(()=>this.fail());
  }
  if(this.mixerPreview)return this.paintMixer(s,source);
  this.updateOilTip(s);
  this.submit(s,geometry);return this.surface;
 }
 /** Submit new input without repainting a frame that still has the same bitmap. */
 submit(s:Stroke,geometry:unknown){
  const j=this.job;
  if(!j||j.id!==s.id||this.mixerPreview||j.geometry===geometry)return;
  if(j.oilNib&&(!j.initialOilContact||s.points.length>1))this.nib.want(s,j.oilSamples??0,j.source.width,j.source.height);
  j.geometry=geometry;j.queued={stroke:s,final:false};this.flush(j);
 }
 private updateOilTip(s:Stroke){
  const j=this.job;
  if(j?.oilNib&&j.id===s.id&&(!j.initialOilContact||s.points.length>1))return this.nib.update(s,j.oilSamples??0,j.source.width,j.source.height);
  return j?.oilTip?.update(this.surface,j.source,s,j.oilSamples??0);
 }
 private paintMixer(s:Stroke,source:HTMLCanvasElement){
  const mixer=this.mixerPreview!,revision=mixer.revision;
  const result=mixer.paint(s,source);
  if(mixer.revision!==revision){this.dirty=mixer.region;queueMicrotask(()=>{if(this.mixerPreview===mixer)this.request();});}
  return result;
 }
 finish(s:Stroke){
  const j=this.job;if(!j||j.id!==s.id||this.failed)return undefined;
  if(this.mixerPreview){
   const preview=this.mixerPreview.paint(s,j.source);
   this.mixerPreview=undefined;this.job=undefined;
   return {preview,done:Promise.resolve(preview)};
  }
  if(j.oilTip){j.oilFinal=s;this.updateOilTip(s);}
  if(j.blankOil&&j.initialOilContact&&j.initialOilBounds&&s.points.length>1&&!this.nib.visible&&oilHardwareUnavailable()){
   // The worker can still be loading on the first quick stroke after startup.
   // Fill in a small release synchronously only when there is no nib to keep it visible.
   const bounds=strokeRasterBounds(s,j.source.width,j.source.height);
   if(bounds.width*bounds.height<=32_768){
    const preview=this.surface,ctx=preview.getContext('2d')!;
    ctx.save();
    ctx.globalAlpha=s.opacity;
    drawStroke(ctx,s,'final',undefined,false,true);
    ctx.restore();
    this.resolveFinal(j);
    return {preview,done:Promise.resolve(preview)};
   }
  }
  if(j.initialOilContact&&j.initialOilBounds&&!j.initialOilPreviewOnly){
   this.surface.getContext('2d')!.drawImage(j.initialOilContact,j.initialOilBounds.x,j.initialOilBounds.y);
   j.initialOilContact=undefined;
   j.oilSamples=Math.max(j.oilSamples??0,1);
  }
  const preview=this.surface,done=new Promise<HTMLCanvasElement|undefined>(resolve=>{j.resolve=resolve;});
  if((s.impastoVersion??0)>=24){
   const points=JSON.stringify(s.points);
   if(points===j.sentOilPoints&&j.inFlight){
    // The worker is already painting the exact release samples.
    j.queued=undefined;
    j.settleOilOnReply=true;
    return {preview,done};
   }
   if(!j.inFlight&&points===j.shownOilPoints){
    this.resolveFinal(j);
    return {preview,done};
   }
  }
  j.queued={stroke:s,final:true};this.flush(j);return{preview,done};
 }
 private flush(j:Job){
  if(this.job!==j||!j.ready||!j.queued)return;
  const priority=j.inFlight&&j.queued.final&&(j.queued.stroke.impastoVersion??0)>=21;
  if(j.inFlight&&!priority)return;
  // A long tablet path is expensive to mix from the beginning on every
  // update. The nib handles fast movement while the exact worker catches up.
  if(!j.queued.final&&j.oilNib&&j.queued.stroke.points.length>400&&j.lastOilUpdate!==undefined){
   const remaining=66-(performance.now()-j.lastOilUpdate);
   if(remaining>0){j.oilUpdateTimer??=setTimeout(()=>{j.oilUpdateTimer=undefined;this.flush(j);},remaining);return;}
  }
  if(j.oilUpdateTimer){clearTimeout(j.oilUpdateTimer);j.oilUpdateTimer=undefined;}
  if(j.oilNib)j.lastOilUpdate=performance.now();
  const q=j.queued;j.queued=undefined;j.inFlight=true;const serial=++this.serial;
  if(priority){j.finalSerial=serial;if(j.timer)clearTimeout(j.timer);}
  const points=q.stroke.points??[];
  if((q.stroke.impastoVersion??0)>=24)j.sentOilPoints=JSON.stringify(points);
  const canAppend=j.pointsRef===points&&points.length>=j.pointCount&&(!j.pointCount||samePoint(points[j.pointCount-1],j.lastPoint));
  const resetPoints=!canAppend;
  const pointDelta=points.slice(resetPoints?0:j.pointCount);
  const {points:_points,...metadata}=q.stroke;
  const hasBitmap=!!(metadata.nature?.bitmap||metadata.dbBitmap),reuseBitmap=hasBitmap&&j.bitmapSent===true;
  if(reuseBitmap){
   if(metadata.nature?.bitmap)metadata.nature={...metadata.nature,bitmap:undefined};
   delete metadata.dbBitmap;
  }
  if(hasBitmap)j.bitmapSent=true;
  // Keep the growing point history on the worker. Only the newly captured
  // samples cross the UI-thread boundary for ordinary pointer updates.
  this.worker!.postMessage({kind:'update',token:j.token,serial,stroke:{...metadata,points:[]},pointDelta,resetPoints,reuseBitmap,final:q.final,priorityFinal:priority});
  j.pointsRef=points;j.pointCount=points.length;j.lastPoint=points.length?{...points[points.length-1]}:undefined;
  j.timer=setTimeout(()=>this.fail(),5000);
}
 private resolveFinal(j:Job){
  this.failures=0;
  if(j.oilNib){const old=this.nib.reset();if(old)this.request();}
  const result=this.surface;
  j.pendingOilPatch?.bitmap?.close();
  this.surface=canvas(1,1);this.job=undefined;j.resolve?.(result);
 }
 private clearInitialOilContact(j:Job){
  const bounds=j.initialOilBounds;
  if(bounds){
   if(j.initialOilContact)j.initialOilContact=undefined;
   else this.surface.getContext('2d')!.clearRect(bounds.x,bounds.y,bounds.width,bounds.height);
   j.initialOilBounds=undefined;
  }
  return bounds;
 }
 private presentPatch(r:RasterRegion,bitmap?:ImageBitmap,oilPixels?:ImageData){
  const ctx=this.surface.getContext('2d')!;
  if(oilPixels)ctx.putImageData(oilPixels,r.x,r.y);
  else if(bitmap){
   ctx.clearRect(r.x,r.y,r.width,r.height);
   ctx.drawImage(bitmap,r.x,r.y);
   bitmap.close();
  }
 }
 private receive(reply:Reply){
  if(reply.oilWarmFailed){this.oilHistory=undefined;return;}
  const j=this.job;
  if(!j||reply.token!==j.token){
   reply.bitmap?.close();reply.deltaMask?.close();reply.deltaPaint?.close();return;
  }
  if(j.finalSerial!==undefined&&reply.serial<j.finalSerial){
   if((reply.bitmap||reply.oilPixels)&&reply.region){
    j.pendingOilPatch?.bitmap?.close();
    j.pendingOilPatch={bitmap:reply.bitmap,oilPixels:reply.oilPixels,region:reply.region};
   }
   else reply.bitmap?.close();
   reply.deltaMask?.close();reply.deltaPaint?.close();return;
  }
  if(j.timer)clearTimeout(j.timer);j.timer=undefined;j.inFlight=false;
  if(reply.unchanged){
   if(reply.final){
    j.oilTip?.restore(this.surface);
    if(j.pendingOilPatch){
     this.clearInitialOilContact(j);
     const {region,bitmap,oilPixels}=j.pendingOilPatch;
     this.presentPatch(region,bitmap,oilPixels);
     j.pendingOilPatch=undefined;
    }
    this.resolveFinal(j);this.request();
   }
   else this.flush(j);
   return;
  }
  if(reply.error||(!reply.bitmap&&!reply.oilPixels)||!reply.region){reply.bitmap?.close();reply.deltaMask?.close();reply.deltaPaint?.close();this.fail();return;}
  const restored=j.oilTip?.restore(this.surface)??this.clearInitialOilContact(j);
  if(j.oilTip||j.oilNib)j.oilSamples=j.pointCount;
  const r=reply.region;let displayRegion=r;
  if(restored){
   const x=Math.min(r.x,restored.x),y=Math.min(r.y,restored.y);
   displayRegion={x,y,width:Math.max(r.x+r.width,restored.x+restored.width)-x,height:Math.max(r.y+r.height,restored.y+restored.height)-y};
  }
  if(this.delta){const oldBox=this.delta.box;if((!reply.deltaMask||!reply.deltaPaint)&&(!reply.maskData||!reply.paintData)||!reply.tiles){reply.bitmap?.close();reply.deltaMask?.close();reply.deltaPaint?.close();this.fail();return;}
   for(const [surface,bitmap,data]of [[this.delta.mask,reply.deltaMask,reply.maskData],[this.delta.patch,reply.deltaPaint,reply.paintData]] as const){const c=surface.getContext('2d')!;if(data){const pixels=c.createImageData(r.width,r.height);pixels.data.set(data);c.putImageData(pixels,r.x,r.y);}else if(bitmap){c.clearRect(r.x,r.y,r.width,r.height);c.drawImage(bitmap,r.x,r.y);bitmap.close();}} 
   for(const tile of reply.tiles){const key=Math.floor(tile.x/64)*64+','+Math.floor(tile.y/64)*64;if(tile.w&&tile.h)this.delta.tiles.set(key,tile);else this.delta.tiles.delete(key);}this.delta.revision++;this.delta.final=!!reply.final;this.delta.support=reply.support;
   const dirty=this.delta.dirty;if(dirty){const x=Math.min(dirty.x,r.x),y=Math.min(dirty.y,r.y);this.delta.dirty={x,y,width:Math.max(dirty.x+dirty.width,r.x+r.width)-x,height:Math.max(dirty.y+dirty.height,r.y+r.height)-y};}else this.delta.dirty=r;
   let box:NativeMixSeed['box']|undefined;for(const value of this.delta.tiles.values()){if(!box)box={...value};else{const right=Math.max(box.x+box.w,value.x+value.w),bottom=Math.max(box.y+box.h,value.y+value.h);box.x=Math.min(box.x,value.x);box.y=Math.min(box.y,value.y);box.w=right-box.x;box.h=bottom-box.y;}}
   this.delta.box=box;
   if(oldBox?.x!==box?.x||oldBox?.y!==box?.y||oldBox?.w!==box?.w||oldBox?.h!==box?.h){for(const b of [oldBox,box])if(b){const x=Math.min(displayRegion.x,b.x),y=Math.min(displayRegion.y,b.y);displayRegion={x,y,width:Math.max(displayRegion.x+displayRegion.width,b.x+b.w)-x,height:Math.max(displayRegion.y+displayRegion.height,b.y+b.h)-y};}}
  }else{reply.deltaMask?.close();reply.deltaPaint?.close();}
  this.presentPatch(r,reply.bitmap,reply.oilPixels);
  const old=this.dirty;if(old){const x=Math.min(old.x,displayRegion.x),y=Math.min(old.y,displayRegion.y);this.dirty={x,y,width:Math.max(old.x+old.width,displayRegion.x+displayRegion.width)-x,height:Math.max(old.y+old.height,displayRegion.y+displayRegion.height)-y};}else this.dirty=displayRegion;
  j.shownOilPoints=j.sentOilPoints;
  if(reply.final||j.settleOilOnReply)this.resolveFinal(j);
  else{
   if(j.oilFinal)this.updateOilTip(j.oilFinal);
   this.flush(j);
  }
  this.request();
 }
}
