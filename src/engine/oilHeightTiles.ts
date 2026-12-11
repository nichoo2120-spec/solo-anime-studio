import type {RasterRegion} from './liveRaster';

const tileSize=64;
export type OilHeightTileData=[string,Float32Array][];
const planes=new WeakMap<HTMLCanvasElement,OilHeightTiles>();

/** Immutable snapshots share untouched tiles with earlier layer prefixes. */
export class OilHeightTiles{
 private readonly tiles:Map<string,Float32Array>;
 constructor(tiles:OilHeightTileData=[]){this.tiles=new Map(tiles);}
 snapshot():OilHeightTileData{return [...this.tiles];}
 read(fallback:CanvasRenderingContext2D,region:RasterRegion,existing?:ImageData){
  const {x,y,width,height}=region;
  const data=new Float32Array(width*height);
  let bytes=existing?.data;
  this.each(region,(key,tx,ty,left,top,right,bottom)=>{
   const tile=this.tiles.get(key);
   if(!tile){
    // Only uncovered tiles need the byte plane. A fully tiled wet stroke
    // can reuse its float heights without a synchronous canvas readback.
    bytes??=fallback.getImageData(x,y,width,height).data;
    for(let row=top;row<bottom;row++){
     const end=(row-y)*width+right-x;
     for(let i=(row-y)*width+left-x;i<end;i++)
      data[i]=bytes[i*4]/255*bytes[i*4+3]/255;
    }
    return;
   }
   for(let row=top;row<bottom;row++){
    const offset=(row-ty)*tileSize+left-tx;
    data.set(tile.subarray(offset,offset+right-left),(row-y)*width+left-x);
   }
  });
  return data;
 }
 write(fallback:CanvasRenderingContext2D,region:RasterRegion,pixels:ImageData,opacity:number,operation:'add'|'erase'|'replace',values?:Float32Array){
  const {x,y,width}=region,source=pixels.data;
  this.each(region,(key,tx,ty,left,top,right,bottom)=>{
   const held=this.tiles.get(key);
   if(!held&&operation==='erase')return;
   const tile=held?.slice()??new Float32Array(tileSize*tileSize);
   if(!held){
    const background=fallback.getImageData(tx,ty,tileSize,tileSize).data;
    for(let i=0;i<tile.length;i++)tile[i]=background[i*4]/255*background[i*4+3]/255;
   }
   for(let row=top;row<bottom;row++)for(let col=left;col<right;col++){
    const index=(row-ty)*tileSize+col-tx,ink=((row-y)*width+col-x)*4;
    const alpha=source[ink+3]/255*opacity;
    if(operation==='replace')tile[index]=values![ink/4];
    else if(operation==='add')tile[index]=Math.min(3,tile[index]+source[ink]/255*alpha);
    else tile[index]*=1-alpha;
   }
   this.tiles.set(key,tile);
  });
 }
 private each({x,y,width,height}:RasterRegion,visit:(key:string,tx:number,ty:number,left:number,top:number,right:number,bottom:number)=>void){
  for(let ty=Math.floor(y/tileSize)*tileSize;ty<y+height;ty+=tileSize){
   for(let tx=Math.floor(x/tileSize)*tileSize;tx<x+width;tx+=tileSize){
    visit(tx+','+ty,tx,ty,Math.max(tx,x),Math.max(ty,y),Math.min(tx+tileSize,x+width),Math.min(ty+tileSize,y+height));
   }
  }
 }
}
export function oilHeightTiles(plane:HTMLCanvasElement){return planes.get(plane);}
export function setOilHeightTiles(plane:HTMLCanvasElement,tiles?:OilHeightTiles){if(tiles)planes.set(plane,tiles);else planes.delete(plane);}
