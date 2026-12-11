import {isBrushBlendVersion} from '../core/brushBlend';
import type {ImpastoControls} from '../core/impasto';
import {oilContact} from './oilContact';
import {setCurrentOilCpu,warmOilLighting} from './oilLightV24';
import {OilHeightTiles,setOilHeightTiles,type OilHeightTileData} from './oilHeightTiles';
import {nativePixelsDiffer} from './nativePixelDelta';
import type {Point,Stroke} from '../core/model';
import {compositePaintStroke,strokeRasterBounds} from './paintCompositing';
import {resetWetSmudgeCaches} from './wetSmudge';
import {resetGentleBlend,applyGentleBlend} from './gentleBlend';
import {resetSilkBlend,applySilkBlend} from './silkBlend';
import {resetBrushBlend,applyBrushBlendLive,brushBlendNeedsDab,setLiveBlendSample,type BlendSampleSource} from './brushBlend';
import {LiveStrokeRaster} from './liveRaster';
import {strokeGeometry} from './strokeGeometry';
import {finalGeometry} from './geometryCache';
import {applyNativeBrushMix} from './nativeBrushMix';
import {resetPigmentMix} from './pigmentMix';
import {drawStroke,LayerRenderer} from './renderer';
import type {OilLayerHistory} from './LiveBlendWorker';
import {newProject,type Layer,type Project} from '../core/model';
import {resetDryBristleV3MixModel} from './dryBristleV3';
import type {RasterRegion} from './liveRaster';
import {oilUsesPressureLoad} from '../core/impasto';
Object.defineProperty(globalThis,'document',{value:{createElement:(tag:string)=>{if(tag!=='canvas')throw Error('Unsupported worker element');return new OffscreenCanvas(1,1);}}});
type Message={kind:'begin'|'update'|'cancel'|'warm-oil'|'oil-warm-history';currentOilCpu?:boolean;oilControls?:ImpastoControls;token:number;serial:number;width:number;height:number;base?:ImageBitmap;blankOil?:boolean;oilPigment?:ImageBitmap;oilHeight?:ImageBitmap;oilFloat?:OilHeightTileData;oilHistory?:OilLayerHistory;readFrequently?:boolean;nativeDelta?:boolean;basePixels?:Uint8ClampedArray;deltaPixels?:Uint8ClampedArray;deltaRegion?:RasterRegion;seeded?:boolean;compactReplies?:boolean;blendSample?:BlendSampleSource;reuseSurfaces?:boolean;stroke?:Stroke;pointDelta?:Point[];resetPoints?:boolean;reuseBitmap?:boolean;final?:boolean;priorityFinal?:boolean};
const worker=self as unknown as {onmessage:(e:MessageEvent<Message>)=>void;postMessage:(data:unknown,transfer?:Transferable[])=>void};
let surfaceMode:boolean|undefined;
let token=0,base:OffscreenCanvas|undefined,target:OffscreenCanvas|undefined,region:RasterRegion|undefined;
let deltaSupport:RasterRegion|undefined,deltaRegion:RasterRegion|undefined;
let deltaBase:Uint8ClampedArray|undefined,deltaRead:OffscreenCanvas|undefined,deltaMask:OffscreenCanvas|undefined,deltaPaint:OffscreenCanvas|undefined;
let pigmentPoints=0;
let blankOil=false,oilCpu=false;
let blankOilPatch:OffscreenCanvas|undefined;
let oilPreviewKey:string|undefined,oilPreviewRegion:RasterRegion|undefined;
let oilPreviewDelivery:Promise<void>|undefined;
// v0.5.292: pen oil strokes load pickup paint. That layer depends only on the
// stroke and the unchanged base, so a helper worker builds it while this
// worker renders the stroke. Any failure falls back to the inline path.
type PickupReply={serial:number;image?:ImageBitmap;missing?:boolean;error?:string};
let pickupWorker:Worker|undefined,pickupFailed=false,pickupSerial=0,pickupPlaneKey=0;
let pickupPlane:{token:number;base:HTMLCanvasElement;key:number;posted:boolean}|undefined;
const pickupWaiting=new Map<number,(reply:PickupReply|undefined)=>void>();
let oilPickupBusy:Promise<void>|undefined;
function pickupHelper(){
 if(pickupFailed)return undefined;
 if(pickupWorker)return pickupWorker;
 try{
  const w=new Worker(new URL('./oilPickup.worker.ts',import.meta.url),{type:'module'});
  w.onmessage=({data}:MessageEvent<PickupReply>)=>{const done=pickupWaiting.get(data.serial);pickupWaiting.delete(data.serial);if(data.error)pickupFailed=true;done?done(data):data.image?.close();};
  const fail=()=>{pickupFailed=true;pickupWorker=undefined;for(const done of pickupWaiting.values())done(undefined);pickupWaiting.clear();};
  w.onerror=e=>{e.preventDefault();fail();};w.onmessageerror=fail;
  return pickupWorker=w;
 }catch{pickupFailed=true;return undefined;}
}
async function requestPickup(s:Stroke,box:RasterRegion,base:HTMLCanvasElement,readFrequently:boolean):Promise<{base:HTMLCanvasElement;image?:ImageBitmap}|undefined>{
 const helper=pickupHelper();if(!helper)return undefined;
 if(!pickupPlane||pickupPlane.token!==token||pickupPlane.base!==base){
  // Copy the unchanged base to the helper in the background. Until it has
  // arrived this worker draws the pickup inline, so the first dab never waits.
  const sent={token,base,key:++pickupPlaneKey,posted:false};pickupPlane=sent;
  createImageBitmap(base as unknown as OffscreenCanvas).then(plane=>{
   if(pickupPlane!==sent||!pickupWorker){plane.close();return;}
   pickupWorker.postMessage({serial:0,planeKey:sent.key,plane,readFrequently},[plane]);sent.posted=true;
  },()=>{if(pickupPlane===sent)pickupPlane=undefined;});
  return undefined;
 }
 if(!pickupPlane.posted)return undefined;
 const serial=++pickupSerial;
 const reply=await new Promise<PickupReply|undefined>(resolve=>{
  // A helper that stops answering must never stall painting.
  const timer=setTimeout(()=>{if(pickupWaiting.delete(serial)){pickupFailed=true;resolve(undefined);}},1500);
  pickupWaiting.set(serial,reply=>{clearTimeout(timer);resolve(reply);});
  helper.postMessage({serial,planeKey:pickupPlane!.key,readFrequently,stroke:s,box});
 });
 if(!reply||reply.missing||reply.error){reply?.image?.close();if(reply?.missing)pickupPlane=undefined;return undefined;}
 return {base,image:reply.image};
}
let oilPigment:HTMLCanvasElement|undefined,oilHeight:HTMLCanvasElement|undefined;
let retainedOil:{key:string;layer:Layer;project:Project;renderer:LayerRenderer}|undefined;
let compactReplies=false,lastPixels:Uint8ClampedArray|undefined;
let oilMask:OffscreenCanvas|undefined;
let nativeMask:OffscreenCanvas|undefined;let nativeStrokeRaster:LiveStrokeRaster|undefined;
let activeStroke:Stroke|undefined,activeStrokeToken=0;
let characterPreviewKey:string|undefined,characterMaskBounds:RasterRegion|undefined;
const union=(a:RasterRegion|undefined,b:RasterRegion)=>{if(!a)return b;const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);return{x,y,width:Math.max(a.x+a.width,b.x+b.width)-x,height:Math.max(a.y+a.height,b.y+b.height)-y};};
// An unchanged native mask can report Infinity/-Infinity extrema. Never let
// those poison the accumulated region or become a zero-width bitmap crop.
function finiteRegion(value:RasterRegion,width:number,height:number,fallback:()=>RasterRegion):RasterRegion{
 const valid=(r:RasterRegion)=>[r.x,r.y,r.width,r.height].every(Number.isFinite)&&r.width>0&&r.height>0;
 const backup=valid(value)?undefined:fallback();
 const r=valid(value)?value:backup&&valid(backup)?backup:{x:0,y:0,width:1,height:1};
 const x=Math.max(0,Math.min(width-1,Math.floor(r.x))),y=Math.max(0,Math.min(height-1,Math.floor(r.y)));
 return{x,y,width:Math.max(1,Math.min(width,Math.ceil(r.x+r.width))-x),height:Math.max(1,Math.min(height,Math.ceil(r.y+r.height))-y)};
}
// Long Mix gestures can contain thousands of tiny tablet samples. The pigment
// pickup and saved stroke keep every captured point; only the provisional brush
// mask uses a size-aware spatial reduction so its geometry stays responsive.
function mixPreviewGeometryStroke(stroke:Stroke):Stroke{
 const source=stroke.points;if(source.length<48)return stroke;
 const spacing=Math.max(4,Math.min(18,(stroke.size||32)*.12));
 const kept:Point[]=[source[0]];let last=source[0];
 for(let i=1;i<source.length-1;i++){
  const p=source[i],next=source[i+1],distance=Math.hypot(p.x-last.x,p.y-last.y);
  const incoming=Math.hypot(p.x-source[i-1].x,p.y-source[i-1].y),outgoing=Math.hypot(next.x-p.x,next.y-p.y);
  const dot=incoming>1e-4&&outgoing>1e-4?((p.x-source[i-1].x)*(next.x-p.x)+(p.y-source[i-1].y)*(next.y-p.y))/(incoming*outgoing):1;
  const pressureChange=Math.abs(p.p-last.p)>.035,velocityChange=Math.abs((p.v??1)-(last.v??1))>.12;
  if(distance>=spacing||pressureChange||velocityChange||dot<.82){kept.push(p);last=p;}
 }
 const end=source[source.length-1];if(last!==end)kept.push(end);
 return kept.length===source.length?stroke:{...stroke,points:kept};
}

// Test builds name the worker to compare each parallel pickup with the inline path.
const verifyOilPickup=(self as unknown as {name?:string}).name==='oil-pickup-verify';
function verifyParallelPickup(tc:CanvasRenderingContext2D,surface:HTMLCanvasElement,s:Stroke,footprint:RasterRegion,bc:HTMLCanvasElement,geometry:ReturnType<typeof finalGeometry>){
 const full=new OffscreenCanvas(tc.canvas.width,tc.canvas.height),fc=full.getContext('2d',{willReadFrequently:true})! as unknown as CanvasRenderingContext2D;
 const {x,y,width,height}=footprint;
 fc.drawImage(bc,x,y,width,height,x,y,width,height);
 compositePaintStroke(fc,surface,s,0,0,footprint,bc,oilPigment,oilHeight,false,geometry);
 const a=fc.getImageData(x,y,width,height).data,b=tc.getImageData(x,y,width,height).data;
 let diff=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i])diff++;
 console.log('WT OILPICKUP '+JSON.stringify({diff,bytes:a.length}));
}
function applyOilHistory(width:number,height:number,history:OilLayerHistory){
 const {key,retain,operations}=history;
 if(retainedOil?.key!==key){
  retainedOil?.renderer.clear();
  const project=newProject('Oil paint',width,height);
  retainedOil={key,project,layer:project.layers[0],renderer:new LayerRenderer(false)};
 }
 const {layer:previous}=retainedOil;
 if(retain>previous.operations.length)throw Error('Oil material history prefix unavailable');
 retainedOil.layer={...previous,operations:[...previous.operations.slice(0,retain),...operations]};
 return retainedOil;
}
// Checks that material warmed ahead of pen-down equals a fresh replay.
function verifyRetainedOil(layer:Layer,project:Project,pickup:boolean){
 const fresh=new LayerRenderer(false),retained=retainedOil!.renderer;
 const planes:[string,HTMLCanvasElement|undefined,HTMLCanvasElement|undefined][]=[['height',retained.getImpastoHeight(layer,project),fresh.getImpastoHeight(layer,project)]];
 if(pickup)planes.push(['pigment',retained.getOilPigment(layer,project),fresh.getOilPigment(layer,project)]);
 for(const [name,a,b] of planes){
  if(!a||!b){console.log('WT OILWARM '+JSON.stringify({name,missing:true}));continue;}
  const read=(c:HTMLCanvasElement)=>c.getContext('2d',{willReadFrequently:true})!.getImageData(0,0,c.width,c.height).data;
  const x=read(a),y=read(b);let diff=0;for(let i=0;i<x.length;i++)if(x[i]!==y[i])diff++;
  console.log('WT OILWARM '+JSON.stringify({name,diff,ops:layer.operations.length}));
 }
 fresh.clear();
}
worker.onmessage=async({data:j})=>{
 while(oilPickupBusy)await oilPickupBusy;
 let pendingBitmaps:ImageBitmap[]=[];
 try{
  // v0.5.293: replay the layer's oil material while the pen is up, so the
  // next pen-down finds the pigment and height planes ready.
  if(j.kind==='oil-warm-history'){
   if(j.oilHistory){
    try{
     const {layer,project,renderer}=applyOilHistory(j.width,j.height,j.oilHistory);
     if(j.oilHistory.pickup)renderer.getOilPigment(layer,project);
     renderer.getImpastoHeight(layer,project);
    }catch{retainedOil?.renderer.clear();retainedOil=undefined;worker.postMessage({oilWarmFailed:true});}
   }
   return;
  }
  if(j.kind==='warm-oil'||j.kind==='begin')setCurrentOilCpu(j.currentOilCpu===true);
  if(j.kind==='warm-oil'){
   if(j.oilControls){
    oilContact(j.oilControls,1);
    oilContact(j.oilControls,1,true);
    warmOilLighting(j.oilControls.impastoVersion);
   }
   return;
  }
  if(j.kind!=='update'){
   blankOil=!!j.blankOil;oilCpu=j.currentOilCpu===true;
   oilPigment=oilHeight=undefined;oilPreviewKey=undefined;oilPreviewRegion=undefined;oilPreviewDelivery=undefined;
   activeStroke=undefined;activeStrokeToken=0;characterPreviewKey=undefined;characterMaskBounds=undefined;
   compactReplies=!!j.compactReplies;pigmentPoints=0;
   if(j.basePixels){if(lastPixels?.length===j.basePixels.length)lastPixels.set(j.basePixels);else lastPixels=j.basePixels.slice();}else if(j.kind!=='cancel'||!j.reuseSurfaces)lastPixels=undefined;
   deltaSupport=j.seeded?j.deltaRegion:undefined;deltaRegion=j.deltaRegion;deltaBase=undefined;
   for(const c of [deltaRead,deltaMask,deltaPaint])if(c)c.width=c.height=0;deltaRead=deltaMask=deltaPaint=undefined;
   resetWetSmudgeCaches();resetGentleBlend();resetSilkBlend();resetBrushBlend();setLiveBlendSample(j.kind==='begin'?j.blendSample:undefined);if(target)resetPigmentMix(target as unknown as HTMLCanvasElement,true);nativeStrokeRaster?.reset();token=j.token;region=undefined;
   if(nativeMask)nativeMask.getContext('2d')!.reset();
   if(j.kind==='cancel'){if(!j.reuseSurfaces){retainedOil?.renderer.clear();retainedOil=undefined;blankOilPatch=oilMask=undefined;if(target)resetPigmentMix(target as unknown as HTMLCanvasElement);for(const c of [base,target,nativeMask])if(c)c.width=c.height=0;base=target=nativeMask=undefined;nativeStrokeRaster=undefined;lastPixels=undefined;surfaceMode=undefined;}return;}
   const readFrequently=j.nativeDelta||j.readFrequently!==false;
   if(!base||!target||base.width!==j.width||base.height!==j.height||surfaceMode!==readFrequently){
    if(target)resetPigmentMix(target as unknown as HTMLCanvasElement);if(base)base.width=base.height=0;if(target)target.width=target.height=0;
    base=new OffscreenCanvas(j.width,j.height);target=new OffscreenCanvas(j.width,j.height);surfaceMode=readFrequently;
   }
   const baseContext=base.getContext('2d',{willReadFrequently:readFrequently})!,targetContext=target.getContext('2d',{willReadFrequently:readFrequently})!;
   if(j.nativeDelta&&j.basePixels){const pixels=baseContext.createImageData(j.width,j.height);pixels.data.set(j.basePixels);baseContext.putImageData(pixels,0,0);targetContext.putImageData(pixels,0,0);}
   else if(!blankOil){baseContext.clearRect(0,0,j.width,j.height);targetContext.clearRect(0,0,j.width,j.height);if(j.base){baseContext.drawImage(j.base,0,0);targetContext.drawImage(j.base,0,0);}}j.base?.close();
   const oilPlane=(image?:ImageBitmap)=>{
    if(!image)return;
    const plane=new OffscreenCanvas(j.width,j.height);
    plane.getContext('2d',{willReadFrequently:true})!.drawImage(image,0,0);
    image.close();
    return plane as unknown as HTMLCanvasElement;
   };
   oilPigment=oilPlane(j.oilPigment);oilHeight=oilPlane(j.oilHeight);
   if(oilHeight&&j.oilFloat)setOilHeightTiles(oilHeight,new OilHeightTiles(j.oilFloat));
   if(j.oilHistory){
    const {layer,project,renderer}=applyOilHistory(j.width,j.height,j.oilHistory);
    if(j.oilHistory.pickup)oilPigment=renderer.getOilPigment(layer,project);
    oilHeight=renderer.getImpastoHeight(layer,project);
    if(verifyOilPickup)verifyRetainedOil(layer,project,j.oilHistory.pickup);
   }
   if(j.nativeDelta){deltaRead=new OffscreenCanvas(j.basePixels?1:j.width,j.basePixels?1:j.height);const read=deltaRead.getContext('2d',{willReadFrequently:true})!;if(j.deltaPixels||j.basePixels)deltaBase=j.deltaPixels??j.basePixels;else{read.drawImage(base,0,0);deltaBase=read.getImageData(0,0,j.width,j.height).data;deltaRead.width=deltaRead.height=1;}deltaMask=new OffscreenCanvas(1,1);deltaPaint=new OffscreenCanvas(1,1);}
   return;
  }
  if(j.token!==token||!base||!target)return;
  let s:Stroke;
  if(j.pointDelta){
   if(!j.stroke)throw Error('Missing stroke metadata');
   const {points:_points,...metadata}=j.stroke;
   if(j.reuseBitmap&&activeStrokeToken===j.token&&activeStroke){
    if(metadata.nature&&activeStroke.nature?.bitmap)metadata.nature={...metadata.nature,bitmap:activeStroke.nature.bitmap};
    if(activeStroke.dbBitmap)metadata.dbBitmap=activeStroke.dbBitmap;
   }
   const reset=!!j.resetPoints||!activeStroke||activeStrokeToken!==j.token||activeStroke.id!==j.stroke.id;
   let current:Stroke;
   if(reset)current={...metadata,points:[]};
   else{current=activeStroke!;Object.assign(current,metadata);}
   current.points.push(...j.pointDelta);activeStroke=current;activeStrokeToken=j.token;s=current;
  }else{
   if(!j.stroke)return;
   s=j.stroke;activeStroke=s;activeStrokeToken=j.token;
  }
  const tc=target.getContext('2d')! as unknown as CanvasRenderingContext2D,bc=base as unknown as HTMLCanvasElement;
  // v3 sends only the new dab rectangle. Previously the entire accumulated
  // stroke was read/transferred on EVERY pointer update, causing long stalls.
  let r:RasterRegion;
  // Bounds fitting is expensive on long strokes. Evaluate at most once, and
  // only if the incremental raster has no valid changed region.
  let bounds:RasterRegion|undefined;
  let geometry:ReturnType<typeof strokeGeometry>|undefined;
  const currentGeometry=()=>geometry??=j.final?finalGeometry(s):strokeGeometry(s.nativeMixVersion?mixPreviewGeometryStroke(s):s,'live');
  const fullBounds=()=>bounds??=strokeRasterBounds(s,target!.width,target!.height,currentGeometry());
  const ownershipBounds=()=>deltaRegion&&deltaRegion.width>0&&deltaRegion.height>0?union(deltaRegion,fullBounds()):fullBounds();
  if(s.silkBlendVersion===1||s.silkBlendVersion===2){
   // v0.5.238 Silk Blend: incremental; only tiles touched by new dabs come back.
   r=applySilkBlend(tc,bc,s,0,0,undefined,bc)??{x:0,y:0,width:1,height:1};
  }else if(isBrushBlendVersion(s.brushBlendVersion)&&s.tool==='brush'){
   // Version 7 previews use the canonical curve and compositing. If release
   // contains no new samples, the displayed bitmap is already the saved result.
   const character=((s.brushBlendVersion??0)>=7);
   const previewKey=character&&!deltaBase&&!s.nature?.bitmap&&!s.dbBitmap&&s.bbSample!=='all'?JSON.stringify({...s,worldStroke:undefined}):undefined;
   if(j.final&&previewKey&&previewKey===characterPreviewKey){
    worker.postMessage({token:j.token,serial:j.serial,unchanged:true,final:true});
    return;
   }
   if(!character&&s.blendRasterVersion===2&&!j.final&&!j.resetPoints&&!brushBlendNeedsDab(tc,s)){
    worker.postMessage({token:j.token,serial:j.serial,unchanged:true});
    return;
   }
   // v0.5.240 Blend mode: the brush's own mask (tip, grain, pressure, spacing)
   // grows live; the blend engine adds dabs incrementally. Final restores and
   // renders the canonical one-pass blend over the final mask (== reload).
   if(!nativeMask||nativeMask.width!==target.width||nativeMask.height!==target.height){nativeMask=new OffscreenCanvas(target.width,target.height);nativeStrokeRaster??=new LiveStrokeRaster();}
   nativeStrokeRaster??=new LiveStrokeRaster();
   const maskContext=nativeMask.getContext('2d')! as unknown as CanvasRenderingContext2D;
   if(character){
    const geometry=finalGeometry(s),footprint=strokeRasterBounds(s,target.width,target.height,geometry);
    const area=union(characterMaskBounds,footprint);
    maskContext.clearRect(area.x,area.y,area.width,area.height);
    drawStroke(maskContext,s,'final',geometry);
    characterMaskBounds=footprint;
    characterPreviewKey=previewKey;
   }else if(j.final&&s.natureVersion!==1){nativeStrokeRaster.reset();maskContext.reset();drawStroke(maskContext,s,'final',currentGeometry());}
   else nativeStrokeRaster.paint(maskContext,s,currentGeometry());
   const changed=applyBrushBlendLive(tc,nativeMask as unknown as HTMLCanvasElement,s,bc,!!j.final,s.points,nativeStrokeRaster.lastRegion);
   const updated=finiteRegion(changed??{x:0,y:0,width:1,height:1},target.width,target.height,()=>({x:0,y:0,width:1,height:1}));
   region=union(region,updated);
   r=j.final?finiteRegion(region,target.width,target.height,fullBounds):updated;
  }else if((s.impastoVersion??0)>=18){
   const key=JSON.stringify(s.points);
   if(j.final&&oilPreviewKey===key){
    if(j.priorityFinal)await oilPreviewDelivery;
    if(j.token===token)worker.postMessage({token:j.token,serial:j.serial,unchanged:true,final:true});
    return;
   }
   oilPreviewKey=key;
   const geometry=finalGeometry(s),footprint=strokeRasterBounds(s,target.width,target.height,geometry);
   r=finiteRegion(union(j.priorityFinal?oilPreviewRegion??region:region,footprint),target.width,target.height,fullBounds);
   oilPreviewRegion=r;
   region=footprint;
   if(blankOil){
    const patch=blankOilPatch??=new OffscreenCanvas(r.width,r.height);
    if(patch.width!==r.width)patch.width=r.width;
    if(patch.height!==r.height)patch.height=r.height;
    const mask=patch.getContext('2d',{willReadFrequently:(s.impastoVersion??0)>=26})! as unknown as CanvasRenderingContext2D;
    mask.resetTransform();
    mask.clearRect(0,0,r.width,r.height);
    mask.save();
    mask.translate(-r.x,-r.y);
    mask.beginPath();
    mask.rect(footprint.x,footprint.y,footprint.width,footprint.height);
    mask.clip();
    mask.globalAlpha=s.opacity;
    drawStroke(mask,s,'final',geometry,false,true);
    mask.restore();
    if(oilCpu){
     // A software drawing surface already holds CPU pixels. Sending those
     // directly avoids waiting for the browser to transfer a graphics image.
     const oilPixels=mask.getImageData(0,0,r.width,r.height);
     worker.postMessage({token:j.token,serial:j.serial,oilPixels,region:r,final:j.final},[oilPixels.data.buffer as ArrayBuffer]);
     return;
    }
    const bitmap=patch.transferToImageBitmap();
    worker.postMessage({token:j.token,serial:j.serial,bitmap,region:r,final:j.final},[bitmap]);
    return;
   }
   const cpuOil=(s.impastoVersion??0)>=26;
   let surface=cpuOil?oilMask:nativeMask;
   if(!surface||surface.width!==target.width||surface.height!==target.height){
    surface=new OffscreenCanvas(target.width,target.height);
    if(cpuOil)oilMask=surface;
    else nativeMask=surface;
   }
   const mask=surface.getContext('2d',{willReadFrequently:cpuOil})! as unknown as CanvasRenderingContext2D;
   const pickupBase=oilPigment??bc;
   const parallel=cpuOil&&oilUsesPressureLoad(s)&&footprint.width>0&&footprint.height>0?
    requestPickup(structuredClone(s),footprint,pickupBase,oilPigment?true:surfaceMode!==false):undefined;
   let release:(()=>void)|undefined;
   if(parallel)oilPickupBusy=new Promise<void>(resolve=>release=resolve);
   let pickup:{base:HTMLCanvasElement;image?:ImageBitmap}|undefined;
   try{
    mask.clearRect(r.x,r.y,r.width,r.height);
    drawStroke(mask,s,'final',geometry,false,true,false,(s.impastoVersion??0)>=24?oilHeight:undefined);
    pickup=parallel?await parallel:undefined;
    tc.clearRect(r.x,r.y,r.width,r.height);
    tc.drawImage(bc,r.x,r.y,r.width,r.height,r.x,r.y,r.width,r.height);
    compositePaintStroke(tc,surface as unknown as HTMLCanvasElement,s,0,0,footprint,bc,oilPigment,oilHeight,false,geometry,pickup);
    if(verifyOilPickup&&pickup)verifyParallelPickup(tc,surface as unknown as HTMLCanvasElement,s,footprint,bc,geometry);
   }finally{pickup?.image?.close();if(parallel){oilPickupBusy=undefined;release!();}}
  }else if(!!s.nativeMixVersion||(s.paintTipVersion===2||s.dryBristleVersion===3)&&s.brushTip!=='color-blender'){
   if(!nativeMask||nativeMask.width!==target.width||nativeMask.height!==target.height){nativeMask=new OffscreenCanvas(target.width,target.height);nativeStrokeRaster??=new LiveStrokeRaster();}
   // Rebuild the canonical final mask, but retain carried pigment: contacts
   // depend only on the unchanged raw path, not the provisional brush geometry.
   // Restore only the old/final footprint before applying that final mask.
   if(j.final){nativeStrokeRaster!.reset();nativeMask.getContext('2d')!.reset();const restore=finiteRegion(union(region,fullBounds()),target.width,target.height,fullBounds);tc.clearRect(restore.x,restore.y,restore.width,restore.height);tc.drawImage(bc,restore.x,restore.y,restore.width,restore.height,restore.x,restore.y,restore.width,restore.height);}
   const maskContext=nativeMask.getContext('2d')! as unknown as CanvasRenderingContext2D;
   if(j.final){resetDryBristleV3MixModel(s);drawStroke(maskContext,s,'final',currentGeometry());}
   else nativeStrokeRaster!.paint(maskContext,s,currentGeometry());
   let updated=finiteRegion(j.final?fullBounds():nativeStrokeRaster!.lastRegion??fullBounds(),target.width,target.height,fullBounds);
   if(s.nativeMixVersion===3&&!j.final){
    if(compactReplies&&!s.transform&&!s.perspective){
     // Only new pigment contacts can change the carried-colour field. Include
     // their footprint, rather than adding a full nib halo to the entire tail.
     const halo=Math.ceil(s.size*1.5+12);let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
     for(let i=Math.max(0,pigmentPoints-1);i<s.points.length;i++){const p=s.points[i];left=Math.min(left,p.x-halo);top=Math.min(top,p.y-halo);right=Math.max(right,p.x+halo);bottom=Math.max(bottom,p.y+halo);}
     if(Number.isFinite(left))updated=finiteRegion(union(updated,{x:left,y:top,width:right-left,height:bottom-top}),target.width,target.height,fullBounds);
    }else{const halo=Math.ceil(s.size*1.5+12);updated=finiteRegion({x:updated.x-halo,y:updated.y-halo,width:updated.width+halo*2,height:updated.height+halo*2},target.width,target.height,fullBounds);}
    pigmentPoints=s.points.length;
   }
   // Repaint/transfer only the changed tail while the pointer moves. The
   // accumulated union is bookkeeping for the FINAL correction only: the
   // final fitted stroke can shrink outside the last provisional footprint.
   region=union(region,updated);
   r=j.final?region:updated;
   if(r.width<1||r.height<1)r={x:0,y:0,width:1,height:1};
   if(s.nativeMixVersion)applyNativeBrushMix(tc,nativeMask as unknown as HTMLCanvasElement,s,0,0,j.final&&s.nativeMixVersion===3?fullBounds():r,bc);
   else{tc.clearRect(r.x,r.y,r.width,r.height);tc.drawImage(bc,r.x,r.y,r.width,r.height,r.x,r.y,r.width,r.height);compositePaintStroke(tc,nativeMask as unknown as HTMLCanvasElement,s,0,0,r,bc);}
  }else if(s.smudgeVersion===3){r=applyGentleBlend(tc,bc,s,0,0,{x:0,y:0,width:target.width,height:target.height},bc)??{x:0,y:0,width:1,height:1};}
  else{
   r=region=union(region,s.points.length?strokeRasterBounds(s,target.width,target.height):{x:0,y:0,width:target.width,height:target.height});
   compositePaintStroke(tc,bc,s,0,0,r,bc);
  }
  r=finiteRegion(r,target.width,target.height,fullBounds);
  if((s.impastoVersion??0)>=21&&!isBrushBlendVersion(s.brushBlendVersion)&&!s.silkBlendVersion){
   // Reuse an identical preview's transfer on release. The window keeps
   // the bitmap until the final message confirms that it has the same samples.
   const {x,y,width,height}=r,replyRegion=r;
   const delivery=createImageBitmap(target,x,y,width,height).then(bitmap=>{
    if(j.token!==token){bitmap.close();return;}
    worker.postMessage({token:j.token,serial:j.serial,bitmap,region:replyRegion,final:j.final},[bitmap]);
   });
   if(!j.final)oilPreviewDelivery=delivery;
   await delivery;
   return;
  }
  if(deltaBase){
   const support=ownershipBounds(),old=deltaSupport;
   // A retained compact mask already owns unchanged historical support.
   // Expanding its bounding box does not change pixels outside the dab.
   if(!old)r=union(r,support);else if(!compactReplies){
    const x=Math.min(old.x,support.x),y=Math.min(old.y,support.y),right=Math.max(old.x+old.width,support.x+support.width),bottom=Math.max(old.y+old.height,support.y+support.height);
    if(old.x!==support.x)r=union(r,{x,y,width:Math.abs(old.x-support.x),height:bottom-y});
    if(old.x+old.width!==support.x+support.width)r=union(r,{x:Math.min(old.x+old.width,support.x+support.width),y,width:Math.abs(old.x+old.width-support.x-support.width),height:bottom-y});
    if(old.y!==support.y)r=union(r,{x,y,width:right-x,height:Math.abs(old.y-support.y)});
    if(old.y+old.height!==support.y+support.height)r=union(r,{x,y:Math.min(old.y+old.height,support.y+support.height),width:right-x,height:Math.abs(old.y+old.height-support.y-support.height)});
   }
   if(j.final&&!compactReplies)r=union(r,support);deltaSupport=support;
  }
  if(deltaBase){   const x=Math.floor(r.x/64)*64,y=Math.floor(r.y/64)*64,right=Math.min(target.width,Math.ceil((r.x+r.width)/64)*64),bottom=Math.min(target.height,Math.ceil((r.y+r.height)/64)*64);
   r={x,y,width:right-x,height:bottom-y};}
  // The pigment target stays exact. Transfer only tiles whose stored pixels
  // changed since the last reply. Keep the original native bitmap conversion
  // for identical pigment values; ownership masks use direct pixel buffers.
  if(compactReplies&&deltaBase&&lastPixels){
   const sampledX=r.x,sampledY=r.y,sampledWidth=r.width;const sampled=tc.getImageData(r.x,r.y,r.width,r.height),a=sampled.data,a32=new Uint32Array(a.buffer),last32=new Uint32Array(lastPixels.buffer);let left=r.width,top=r.height,right=0,bottom=0;
   for(let y=0;y<r.height;y++)for(let x=0;x<r.width;x++){const at=(y*r.width+x)*4,from=((r.y+y)*target.width+r.x+x)*4;if(last32[from/4]!==a32[at/4]&&nativePixelsDiffer(lastPixels,a,from,at)){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);}}
   if(right>left&&bottom>top){const x=Math.floor((r.x+left)/64)*64,y=Math.floor((r.y+top)/64)*64,ex=Math.min(target.width,Math.ceil((r.x+right)/64)*64),ey=Math.min(target.height,Math.ceil((r.y+bottom)/64)*64);r={x,y,width:ex-x,height:ey-y};}else r={x:r.x,y:r.y,width:Math.min(64,r.width),height:Math.min(64,r.height)};
   // Reuse the first readback when packing the smaller changed rectangle.
   const data=new Uint8ClampedArray(r.width*r.height*4); for(let y=0;y<r.height;y++){const from=((r.y+y-sampledY)*sampledWidth+r.x-sampledX)*4;data.set(a.subarray(from,from+r.width*4),y*r.width*4);}const ownership=new Uint8ClampedArray(data.length),paint=new Uint8ClampedArray(data.length),tiles:{x:number;y:number;w:number;h:number}[]=[],support=ownershipBounds(),data32=new Uint32Array(data.buffer),base32=new Uint32Array(deltaBase.buffer),paint32=new Uint32Array(paint.buffer);
   for(let y=0;y<r.height;y++)lastPixels.set(data.subarray(y*r.width*4,(y+1)*r.width*4),((r.y+y)*target.width+r.x)*4);
   for(let ty=0;ty<r.height;ty+=64)for(let tx=0;tx<r.width;tx+=64){let left=64,top=64,right=0,bottom=0;for(let y=ty;y<Math.min(ty+64,r.height);y++)for(let x=tx;x<Math.min(tx+64,r.width);x++){const at=(y*r.width+x)*4,from=((r.y+y)*target.width+r.x+x)*4;if(r.x+x<support.x||r.y+y<support.y||r.x+x>=support.x+support.width||r.y+y>=support.y+support.height||base32[from/4]===data32[at/4]||!nativePixelsDiffer(deltaBase,data,from,at))continue;ownership[at+3]=255;paint32[at/4]=data32[at/4];left=Math.min(left,x-tx);top=Math.min(top,y-ty);right=Math.max(right,x-tx+1);bottom=Math.max(bottom,y-ty+1);}tiles.push(right>left&&bottom>top?{x:r.x+tx+left,y:r.y+ty+top,w:right-left,h:bottom-top}:{x:r.x+tx,y:r.y+ty,w:0,h:0});}
   const bitmap=await createImageBitmap(target,r.x,r.y,r.width,r.height);pendingBitmaps.push(bitmap);if(j.token!==token)return;worker.postMessage({token:j.token,serial:j.serial,region:r,final:j.final,bitmap,maskData:ownership,paintData:paint,tiles,support},[bitmap,ownership.buffer as ArrayBuffer,paint.buffer as ArrayBuffer]);pendingBitmaps=[];return;
  }
  if(oilCpu&&(s.impastoVersion??0)>=26&&!j.nativeDelta){
   const oilPixels=tc.getImageData(r.x,r.y,r.width,r.height);
   worker.postMessage({token:j.token,serial:j.serial,oilPixels,region:r,final:j.final},[oilPixels.data.buffer]);
   return;
  }
  const bitmap=await createImageBitmap(target,r.x,r.y,r.width,r.height);pendingBitmaps.push(bitmap);
  if(j.token!==token){bitmap.close();return;}
  let maskBitmap:ImageBitmap|undefined,paintBitmap:ImageBitmap|undefined,tiles:{x:number;y:number;w:number;h:number}[]|undefined;
  if(deltaBase&&deltaRead&&deltaMask&&deltaPaint){
   // Compare native pixels off the pen/UI thread. Expand to fixed document
   // tiles so the main thread can replace or clear complete ownership entries.
   const x=r.x,y=r.y,W=r.width,H=r.height;
   for(const c of [deltaRead,deltaMask,deltaPaint]){if(c.width!==W)c.width=W;if(c.height!==H)c.height=H;}
   const read=deltaRead.getContext('2d',{willReadFrequently:true})!;read.clearRect(0,0,W,H);read.drawImage(bitmap,0,0);const after=read.getImageData(0,0,W,H).data,mc=deltaMask.getContext('2d')!,pc=deltaPaint.getContext('2d')!,ownership=mc.createImageData(W,H),pixels=pc.createImageData(W,H),support=ownershipBounds();tiles=[];
   for(let ty=0;ty<H;ty+=64)for(let tx=0;tx<W;tx+=64){let left=64,top=64,right=0,bottom=0;
    for(let iy=ty;iy<Math.min(H,ty+64);iy++)for(let ix=tx;ix<Math.min(W,tx+64);ix++){const at=(iy*W+ix)*4,from=((y+iy)*target.width+x+ix)*4;if(x+ix<support.x||y+iy<support.y||x+ix>=support.x+support.width||y+iy>=support.y+support.height)continue;if(!nativePixelsDiffer(deltaBase,after,from,at))continue;ownership.data[at+3]=255;pixels.data[at]=after[at];pixels.data[at+1]=after[at+1];pixels.data[at+2]=after[at+2];pixels.data[at+3]=after[at+3];left=Math.min(left,ix-tx);top=Math.min(top,iy-ty);right=Math.max(right,ix-tx+1);bottom=Math.max(bottom,iy-ty+1);}
    tiles.push(right>left&&bottom>top?{x:x+tx+left,y:y+ty+top,w:right-left,h:bottom-top}:{x:x+tx,y:y+ty,w:0,h:0});
   }
   mc.putImageData(ownership,0,0);pc.putImageData(pixels,0,0);maskBitmap=await createImageBitmap(deltaMask);pendingBitmaps.push(maskBitmap);paintBitmap=await createImageBitmap(deltaPaint);pendingBitmaps.push(paintBitmap);
  }
  if(j.token!==token){bitmap.close();maskBitmap?.close();paintBitmap?.close();return;}
  worker.postMessage({token:j.token,serial:j.serial,bitmap,region:r,final:j.final,deltaMask:maskBitmap,deltaPaint:paintBitmap,tiles,support:deltaBase?ownershipBounds():undefined},[bitmap,...(maskBitmap?[maskBitmap]:[]),...(paintBitmap?[paintBitmap]:[])]);pendingBitmaps=[];
 }catch(error){worker.postMessage({token:j.token,serial:j.serial,error:String(error)});}finally{for(const bitmap of pendingBitmaps)bitmap.close();}
};
