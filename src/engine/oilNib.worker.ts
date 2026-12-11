import type {ImpastoControls} from '../core/impasto';
import type {Point,Stroke} from '../core/model';
import {oilContact} from './oilContact';
import {setCurrentOilCpu,warmOilLighting} from './oilLightV24';
import {strokeRasterBounds} from './paintCompositing';
import {drawStroke} from './renderer';
import {finalGeometry} from './geometryCache';
import {oilNibHints,setOilNibHints} from './stampBrush';
Object.defineProperty(globalThis,'document',{value:{createElement:(tag:string)=>{if(tag!=='canvas')throw Error('Unsupported worker element');return new OffscreenCanvas(1,1);}}});

/** v0.5.290 provisional oil nib.
 * The exact oil result is a whole-stroke render in the paint worker, so on a
 * long stroke it can trail the pen. This worker paints only the newest part
 * of the stroke with the same brush, on a clear surface, so paint appears
 * under the pen within a frame. The main thread lays it over the exact
 * preview and removes it as soon as the exact pixels catch up. Saved strokes
 * and the committed result never use these pixels. */
type Message={kind:'warm';oilControls?:ImpastoControls}|
 {kind:'paint';cpuDisplay?:boolean;serial:number;stroke:Stroke;pointDelta:Point[];reset:boolean;from:number;width:number;height:number;join:number};
const worker=self as unknown as {onmessage:(e:MessageEvent<Message>)=>void;postMessage:(data:unknown,transfer?:Transferable[])=>void};
let surface:OffscreenCanvas|undefined;
let points:Point[]=[];
/** Keeps one provisional patch to roughly a 400 x 400 pixel render. */
const maxNibPixels=160_000;
// Bound preview geometry work without throwing away paint that the exact
// worker has yet to show. Keep the end points and the exact-to-preview join.
function previewSamples(points:Point[],start:number,join:number){
 const count=points.length-start,limit=400;
 if(count<=limit)return {points:points.slice(start),join};
 const step=(count-1)/(limit-1),indices=Array.from({length:limit},(_,i)=>Math.round(i*step));
 const joinIndex=indices.findIndex(index=>index>=join);
 indices[joinIndex]=join;
 return {points:indices.map(index=>points[start+index]),join:joinIndex};
}
worker.onmessage=({data})=>{
 if(data.kind==='warm'){
  // The nib always lights on the CPU: its patch is small, and a second
  // WebGL context would compete with the exact worker and the display.
  setCurrentOilCpu(true);
  if(data.oilControls){
   try{oilContact(data.oilControls,1);warmOilLighting(data.oilControls.impastoVersion);}catch{/* warm-up only */}
  }
  return;
 }
 const {serial,width,height,from}=data;
 try{
  setCurrentOilCpu(true);
  if(data.reset)points=[];
  points.push(...data.pointDelta);
  const sampled=previewSamples(points,from,data.join),join=sampled.join;
  const whole:Stroke={...data.stroke,points:from?previewSamples(points,0,0).points:sampled.points};
  const original:Stroke={...data.stroke,points:sampled.points,taperStart:from?0:data.stroke.taperStart};
  setOilNibHints(from?oilNibHints(whole,finalGeometry(whole)):undefined);
  const originalGeometry=finalGeometry(original);
  const full=strokeRasterBounds(original,width,height,originalGeometry);
  if(!full.width||!full.height){worker.postMessage({serial});return;}
  // A very large brush paints a reduced copy; it is provisional and is
  // replaced by the exact pixels within a few frames.
  const scale=Math.min(1,Math.sqrt((data.cpuDisplay?32_000:maxNibPixels)/(full.width*full.height)));
  const s:Stroke=scale<1?{...original,size:original.size*scale,points:original.points.map(p=>({...p,x:(p.x-full.x)*scale,y:(p.y-full.y)*scale}))}:original;
  const geometry=scale<1?finalGeometry(s):originalGeometry;
  const box=scale<1?{x:0,y:0,width:Math.ceil(full.width*scale),height:Math.ceil(full.height*scale)}:full;
  const canvas=surface??=new OffscreenCanvas(box.width,box.height);
  if(canvas.width!==box.width)canvas.width=box.width;
  if(canvas.height!==box.height)canvas.height=box.height;
  // A software surface, like the exact oil worker's, avoids contending with
  // the display for the graphics process.
  const ctx=canvas.getContext('2d',{willReadFrequently:true})! as unknown as CanvasRenderingContext2D;
  ctx.resetTransform();
  ctx.clearRect(0,0,box.width,box.height);
  ctx.save();
  ctx.translate(-box.x,-box.y);
  ctx.globalAlpha=s.opacity;
  drawStroke(ctx,s,'final',geometry,false,true);
  ctx.restore();
  if(join>0&&s.points.length>1){
   // The patch starts on paint the exact preview already shows. Fade it in
   // across that overlap, reaching full strength at the last exact sample,
   // so the two do not paint the same place twice or leave a start rim.
   // The exact stroke's rounded end reaches past its last sample, so the
   // patch reaches full strength a short way ahead of that sample.
   let index=Math.min(join,s.points.length-1),reach=0;
   while(index<s.points.length-1&&reach<s.size*.18){reach+=Math.hypot(s.points[index+1].x-s.points[index].x,s.points[index+1].y-s.points[index].y);index++;}
   const origin=s.points[0],end=s.points[index];
   const dx=end.x-origin.x,dy=end.y-origin.y,step=Math.hypot(dx,dy);
   if(step>.5){
    // Mask only the overlap near the join. A full-patch gradient would
    // fade out fresh paint when the pen doubles back past the join.
    const gradient=ctx.createLinearGradient(origin.x-box.x,origin.y-box.y,end.x-box.x,end.y-box.y);
    gradient.addColorStop(0,'#000');
    const joint=s.points[Math.min(join,s.points.length-1)];
    const at=((joint.x-origin.x)*dx+(joint.y-origin.y)*dy)/(step*step);
    if(at>0&&at<1)gradient.addColorStop(at,'rgba(0,0,0,.75)');
    gradient.addColorStop(1,'transparent');
    ctx.globalCompositeOperation='destination-out';
    ctx.strokeStyle=gradient;
    ctx.lineWidth=s.size*1.7;
    ctx.lineCap='round';
    ctx.lineJoin='round';
    ctx.beginPath();
    ctx.moveTo(origin.x-box.x,origin.y-box.y);
    for(let i=1;i<=index;i++)ctx.lineTo(s.points[i].x-box.x,s.points[i].y-box.y);
    ctx.stroke();
    ctx.globalCompositeOperation='source-over';
   }
  }
  if(data.cpuDisplay){
   const pixels=ctx.getImageData(0,0,box.width,box.height);
   worker.postMessage({serial,pixels,region:full},[pixels.data.buffer]);
   return;
  }
  const bitmap=canvas.transferToImageBitmap();
  worker.postMessage({serial,bitmap,region:full},[bitmap]);
 }catch(error){worker.postMessage({serial,error:String(error)});}
 finally{setOilNibHints(undefined);}
};
