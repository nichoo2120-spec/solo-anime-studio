// v0.5.292: builds the pressure-loaded oil pickup layer for live pen strokes
// while the live blend worker renders the stroke itself. The code is the same
// as the inline path (oilPickupLayer), so the pixels are identical.
import type {Stroke} from '../core/model';
import type {RasterRegion} from './liveRaster';
import {finalGeometry} from './geometryCache';
import {oilPickupLayer} from './stampBrush';
Object.defineProperty(globalThis,'document',{value:{createElement:(tag:string)=>{if(tag!=='canvas')throw Error('Unsupported worker element');return new OffscreenCanvas(1,1);}}});
type Request={serial:number;planeKey:number;plane?:ImageBitmap;readFrequently?:boolean;stroke?:Stroke;box?:RasterRegion};
const worker=self as unknown as {onmessage:(e:MessageEvent<Request>)=>void;postMessage:(data:unknown,transfer?:Transferable[])=>void};
let plane:OffscreenCanvas|undefined,planeKey=-1;
worker.onmessage=({data:j})=>{
 try{
  if(j.plane){
   const next=new OffscreenCanvas(j.plane.width,j.plane.height);
   next.getContext('2d',{willReadFrequently:j.readFrequently!==false})!.drawImage(j.plane,0,0);
   j.plane.close();plane=next;planeKey=j.planeKey;
  }
  if(!j.stroke||!j.box)return;
  if(!plane||planeKey!==j.planeKey){worker.postMessage({serial:j.serial,missing:true});return;}
  const layer=oilPickupLayer(plane as unknown as HTMLCanvasElement,j.stroke,finalGeometry(j.stroke),j.box) as unknown as OffscreenCanvas|undefined;
  if(!layer){worker.postMessage({serial:j.serial});return;}
  const image=layer.transferToImageBitmap();
  worker.postMessage({serial:j.serial,image},[image]);
 }catch(error){worker.postMessage({serial:j.serial,error:String(error)});}
};
