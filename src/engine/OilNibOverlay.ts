import {oilHardwareUnavailable} from './oilLightV24';
import type {ImpastoControls} from '../core/impasto';
import type {Point,Stroke} from '../core/model';
import type {RasterRegion} from './liveRaster';

type Reply={serial:number;bitmap?:ImageBitmap;pixels?:ImageData;region?:RasterRegion;error?:string};
type Pending={serial:number;from:number;upTo:number;id:string};
type Patch={image:ImageBitmap|HTMLCanvasElement;region:RasterRegion;upTo:number;id:string};

/** Most samples the provisional nib paints. Paint further behind waits for
 * the exact worker instead of making this patch slower than a display frame. */
const maxNibPoints=400;
const union=(a:RasterRegion|undefined,b:RasterRegion|undefined)=>{
 if(!a)return b;if(!b)return a;
 const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
 return {x,y,width:Math.max(a.x+a.width,b.x+b.width)-x,height:Math.max(a.y+a.height,b.y+b.height)-y};
};

/** v0.5.290: keep oil paint under the pen while the exact whole-stroke oil
 * render catches up on a long stroke.
 *
 * A second worker paints only the newest samples with the same brush. The
 * patch is a display overlay: it is drawn over the layer on screen and never
 * written into the exact preview, the committed stroke or a saved file. It is
 * hidden as soon as the exact pixels include its samples. */
export class OilNibOverlay{
 private worker?:Worker;private failed=false;private serial=0;
 private pending?:Pending;private latest?:Patch;private shown?:Patch;
 private sentId?:string;private sentPoints?:Point[];private sentCount=0;
 private wanted?:{stroke:Stroke;accepted:number;width:number;height:number};
 constructor(private readonly request:()=>void){}
 warm(controls:ImpastoControls){
  if(!this.start())return;
  const {impastoVersion,oilTip,oilSoftness,oilBristles}=controls;
  this.worker!.postMessage({kind:'warm',oilControls:{impastoVersion,oilTip,oilSoftness,oilBristles}});
 }
 private start(){
  if(this.worker)return true;
  if(this.failed||typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined'||typeof createImageBitmap==='undefined')return false;
  try{
   const w=this.worker=new Worker(new URL('./oilNib.worker.ts',import.meta.url),{type:'module'});
   w.onmessage=e=>this.receive(e.data);
   w.onerror=e=>{e.preventDefault();this.fail();};
   w.onmessageerror=()=>this.fail();
   return true;
  }catch{this.fail();return false;}
 }
 private fail(){this.sentId=undefined;this.failed=true;this.worker?.terminate();this.worker=undefined;this.pending=undefined;this.request();}
 private close(patch?:Patch){if(patch&&patch!==this.latest&&patch!==this.shown){if(patch.image instanceof HTMLCanvasElement)patch.image.width=patch.image.height=0;else patch.image.close();}}
 /** Forget the current stroke. Returns the screen region that showed a patch. */
 reset(){
  const old=this.shown?.region;
  const {latest,shown}=this;
  this.latest=this.shown=undefined;this.pending=undefined;this.wanted=undefined;this.serial++;
  this.sentId=undefined;this.sentPoints=undefined;this.sentCount=0;
  this.close(latest);this.close(shown);
  return old;
 }
 dispose(){this.reset();this.worker?.terminate();this.worker=undefined;}
 /** Ask for newer nib pixels. Called with every pen sample. */
 want(s:Stroke,accepted:number,width:number,height:number){
  if(s.points.length<2||s.points.length<=accepted){this.wanted=undefined;return;}
  this.wanted={stroke:s,accepted,width,height};
  this.send();
 }
 /** Choose the patch to show for this frame. Returns the region that changed. */
 update(s:Stroke,accepted:number,width:number,height:number):RasterRegion|undefined{
  this.want(s,accepted,width,height);
  const latest=this.latest;
  const patch=latest&&latest.id===s.id&&latest.upTo>accepted?latest:undefined;
  if(latest&&!patch&&latest.upTo<=accepted){this.latest=undefined;this.close(latest);}
  if(patch===this.shown)return undefined;
  const old=this.shown;
  this.shown=patch;
  this.close(old);
  return union(old?.region,patch?.region);
 }
 /** Hide the patch, for example when the exact stroke is resolved. */
 hide(){const old=this.shown;this.shown=undefined;this.close(old);return old?.region;}
 /** Draw the provisional nib over the layer that was just drawn. */
 draw(ctx:CanvasRenderingContext2D){
  const patch=this.shown;
  if(!patch)return;
  const {x,y,width,height}=patch.region;
  ctx.drawImage(patch.image,x,y,width,height);
 }
 get visible(){return !!this.shown;}
 /** Whether this overlay is painting, or showing, the given stroke. */
 holds(id:string){return this.sentId===id||this.latest?.id===id||this.shown?.id===id;}
 private send(){
  const want=this.wanted;
  if(!want||this.pending||!this.start())return;
  const {stroke:s,accepted,width,height}=want,points=s.points,count=points.length;
  if(this.latest?.id===s.id&&this.latest.upTo>=count)return;
  // Start a little behind the last exact sample so the patch joins the
  // exact paint instead of leaving a gap where they meet.
  const overlap=Math.max(6,s.size*.3);
  const joined=Math.max(0,Math.min(accepted,count)-1);
  let from=joined,travel=0;
  while(from>0&&travel<overlap){travel+=Math.hypot(points[from].x-points[from-1].x,points[from].y-points[from-1].y);from--;}
  from=Math.max(from,count-maxNibPoints);
  const {points:_points,...metadata}=s;
  // The worker keeps the whole stroke so its partial render can use the
  // stroke's overall opacity; only new samples cross the thread boundary.
  const last=this.sentPoints?.[this.sentCount-1];
  const append=this.sentId===s.id&&this.sentPoints===points&&count>=this.sentCount&&
   (!this.sentCount||!!last&&last===points[this.sentCount-1]);
  const pointDelta:Point[]=points.slice(append?this.sentCount:0);
  this.sentId=s.id;this.sentPoints=points;this.sentCount=count;
  const serial=++this.serial;
  this.pending={serial,from,upTo:count,id:s.id};
  this.worker!.postMessage({kind:'paint',serial,cpuDisplay:(s.impastoVersion??0)>=26&&oilHardwareUnavailable(),stroke:{...metadata,points:[]},pointDelta,reset:!append,from,width,height,join:from>0?Math.max(0,joined-from):0});
 }
 private receive(reply:Reply){
  const pending=this.pending;
  if(!pending||reply.serial!==pending.serial){reply.bitmap?.close();return;}
  this.pending=undefined;
  if(reply.error){this.fail();return;}
  let image:ImageBitmap|HTMLCanvasElement|undefined=reply.bitmap;
  if(reply.pixels&&reply.region){
   const patch=document.createElement('canvas');
   patch.width=reply.pixels.width;patch.height=reply.pixels.height;
   patch.getContext('2d',{willReadFrequently:true})!.putImageData(reply.pixels,0,0);
   image=patch;
  }
  if(image&&reply.region){
   const old=this.latest;
   this.latest={image,region:reply.region,upTo:pending.upTo,id:pending.id};
   this.close(old);
   this.request();
  }
  // Newer samples may have arrived while this patch was painted.
  if(this.wanted&&this.wanted.stroke.id===pending.id&&this.wanted.stroke.points.length>pending.upTo)this.send();
 }
}
