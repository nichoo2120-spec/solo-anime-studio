import {pressureResponse} from './strokeGeometry';
import type {Point, Stroke} from '../core/model';
import type {RasterRegion} from './liveRaster';

const tileSize=64;
const bristles=24;
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
type Tile={pigment:Float32Array; pixels:ImageData; x:number; y:number};
export type OilTiles=Map<number,Tile>;

export function realOilBounds(stroke:Stroke,width:number,height:number):RasterRegion{
 const pad=stroke.size+4;
 let left=width,top=height,right=0,bottom=0;
 for(const p of stroke.points){
  left=Math.min(left,p.x-pad);top=Math.min(top,p.y-pad);
  right=Math.max(right,p.x+pad);bottom=Math.max(bottom,p.y+pad);
 }
 const x=Math.max(0,Math.floor(left)),y=Math.max(0,Math.floor(top));
 return {x,y,width:Math.max(0,Math.min(width,Math.ceil(right))-x),height:Math.max(0,Math.min(height,Math.ceil(bottom))-y)};
}

/** One stroke transaction. Tiles are cloned on first write. The first four
 * channels store unlit RGB and coverage, the fifth stores paint height. */
export class RealOilStroke {
 readonly tiles:OilTiles;
 private owned=new Set<number>();
 private dirty=new Map<number,RasterRegion>();
 bounds?:RasterRegion;
 private next=0;
 private last?:Point;
 private turn=0;
 private direction?:number;
 private travelled=0;
 private readonly load=new Float32Array(bristles*5);
 private readonly columns:number;
 constructor(private readonly ctx:CanvasRenderingContext2D,base?:OilTiles){
  this.tiles=new Map(base);
  this.columns=Math.ceil(ctx.canvas.width/tileSize);
 }
 private key(x:number,y:number){return Math.floor(x/tileSize)+Math.floor(y/tileSize)*this.columns;}
 private tile(key:number,write:boolean){
  let tile=this.tiles.get(key);
  if(!tile){
   const x=key%this.columns*tileSize,y=Math.floor(key/this.columns)*tileSize;
   const pixels=this.ctx.getImageData(x,y,Math.min(tileSize,this.ctx.canvas.width-x),Math.min(tileSize,this.ctx.canvas.height-y));
   const pigment=new Float32Array(pixels.width*pixels.height*5);
   for(let i=0,j=0;i<pigment.length;i+=5,j+=4){
    pigment[i]=pixels.data[j];pigment[i+1]=pixels.data[j+1];pigment[i+2]=pixels.data[j+2];pigment[i+3]=pixels.data[j+3]/255;
   }
   tile={pigment,pixels,x,y};this.tiles.set(key,tile);this.owned.add(key);
  }else if(write&&!this.owned.has(key)){
   const pixels=this.ctx.createImageData(tile.pixels.width,tile.pixels.height);
   pixels.data.set(tile.pixels.data);
   tile={...tile,pixels,pigment:tile.pigment.slice()};this.tiles.set(key,tile);this.owned.add(key);
  }
  return tile;
 }
 private height(x:number,y:number){
  if(x<0||y<0||x>=this.ctx.canvas.width||y>=this.ctx.canvas.height)return 0;
  const t=this.tiles.get(this.key(x,y));
  return t?.pigment[((y-t.y)*t.pixels.width+x-t.x)*5+4]??0;
 }
 private pickup(x:number,y:number,lane:number,amount:number,retain:number){
  x=Math.floor(x);y=Math.floor(y);
  if(x<0||y<0||x>=this.ctx.canvas.width||y>=this.ctx.canvas.height)return;
  const tile=this.tile(this.key(x,y),false),i=((y-tile.y)*tile.pixels.width+x-tile.x)*5;
  const d=tile.pigment,k=lane*5;
  if(d[i+3]<.04){
   this.load[k+3]*=retain;
   this.load[k+4]*=retain;
   return;
  }
  const m=amount*d[i+3];
  for(let c=0;c<3;c++)this.load[k+c]+=(d[i+c]-this.load[k+c])*m;
  this.load[k+3]+=(d[i+3]-this.load[k+3])*amount;
  this.load[k+4]+=(d[i+4]-this.load[k+4])*amount;
 }
 append(s:Stroke){
  // Rewind only if a driver supplies late samples and the caller replaces the
  // path. Normal append-only input runs each segment exactly once.
  const color=parseInt(s.color.slice(1),16);
  const rgb=[color>>16&255,color>>8&255,color&255];
  for(;this.next<s.points.length;this.next++){
   const raw=s.points[this.next],b={...raw,p:s.pressure?pressureResponse(raw.p**s.response,s.pressureCurve):1};
   this.segment(this.last??b,b,s,rgb);
   this.last=b;
  }
  this.light();
 }
 private segment(a:Point,b:Point,s:Stroke,rgb:number[]){
  const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
  const tilt=b as Point&{az?:number;alt?:number};
  const azimuth=tilt.az===undefined?undefined:tilt.az*Math.PI/180;
  const aim=length>0?Math.atan2(dy,dx):(this.direction??azimuth??0);
  const old=this.direction??aim,turn=Math.atan2(Math.sin(aim-old),Math.cos(aim-old));
  this.direction=aim;this.turn=this.turn*.4+turn*.6;
  const radius=s.size*.5*(.32+.68*Math.sqrt(Math.max(a.p,b.p)))*(1-.12*Math.min(1,Math.abs(this.turn)));
  const ux=Math.cos(aim),uy=Math.sin(aim),nx=-uy,ny=ux;
  const cap=Math.max(.7,radius*.13);
  const skew=azimuth===undefined?0:Math.sin(azimuth-aim)*(1-(tilt.alt??90)/90)*.22;
  const padX=Math.abs(nx)*radius+Math.abs(ux)*(cap+Math.abs(skew)*radius)+2,padY=Math.abs(ny)*radius+Math.abs(uy)*(cap+Math.abs(skew)*radius)+2;
  const left=Math.max(0,Math.floor(Math.min(a.x,b.x)-padX)),right=Math.min(this.ctx.canvas.width,Math.ceil(Math.max(a.x,b.x)+padX));
  const top=Math.max(0,Math.floor(Math.min(a.y,b.y)-padY)),bottom=Math.min(this.ctx.canvas.height,Math.ceil(Math.max(a.y,b.y)+padY));
  if(left>=right||top>=bottom)return;
  const mix=1-clamp((b.p-.45)/.36);
  const retain=Math.exp(-length/Math.max(8,s.size*1.65));
  if(mix>0)for(let lane=0;lane<bristles;lane++){
   const offset=((lane+.5)/bristles*2-1)*radius;
   this.pickup(a.x+nx*offset,a.y+ny*offset,lane,.55*mix,retain);
  }
  for(let ty=Math.floor(top/tileSize);ty*tileSize<bottom;ty++)for(let tx=Math.floor(left/tileSize);tx*tileSize<right;tx++){
   const key=ty*this.columns+tx,tile=this.tile(key,true),out=tile.pigment;
   const x0=Math.max(left,tile.x),x1=Math.min(right,tile.x+tile.pixels.width);
   const y0=Math.max(top,tile.y),y1=Math.min(bottom,tile.y+tile.pixels.height);
   let changed=false;
   for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const px=x+.5-a.x,py=y+.5-a.y,offset=px*nx+py*ny;
    const along=px*ux+py*uy-offset*skew,across=offset/Math.max(radius,.1);
    if(along < -cap||along>length+cap||Math.abs(across)>1.02)continue;
    const t=length?clamp(along/length):1,p=a.p+(b.p-a.p)*t;
    const lanePosition=clamp((across+1)*.5)*bristles;
    const lane=Math.min(bristles-1,Math.floor(lanePosition)),k=lane*5;
    const bristle=.5+.5*Math.cos((lanePosition-lane)*Math.PI*2);
    const longitudinal=clamp((along+cap)/cap)*clamp((length+cap-along)/cap);
    const entry=clamp((this.travelled+Math.max(0,along))/(s.size*.55));
    const hairs=clamp((bristle-.4)*4);
    const dry=1-Math.max(1-entry,clamp((.66-p)*2.6))*.83*(1-hairs);
    const edge=clamp((1-Math.abs(across))*radius+.15),coverage=edge*longitudinal*dry;
    const deposit=clamp((p-.32)/.54)**1.35;
    const fresh=coverage*deposit*s.opacity;
    const transfer=coverage*(1-deposit)*this.load[k+3]*s.opacity*.44;
    if(fresh+transfer<.001)continue;
    const i=((y-tile.y)*tile.pixels.width+x-tile.x)*5;
    const strength=Math.min(1,fresh+transfer),alpha=out[i+3]*(1-strength)+strength;
    for(let c=0;c<3;c++)out[i+c]=(out[i+c]*out[i+3]*(1-strength)+rgb[c]*fresh+this.load[k+c]*transfer)/alpha;
    out[i+3]=alpha;
    const outer=clamp(-across*this.turn*1.8);
    const lip=clamp((Math.abs(across)-.72)*5)*(1+outer*.9);
    const bead=(.54+bristle*.10+lip*.55)*deposit;
    const moved=this.load[k+4];
    // Smooth and move existing relief with the carried paint, including
    // height removed from high regions and carried onto thinner ones.
    const wet=coverage*(1-deposit)*.35;
    out[i+4]=Math.max(out[i+4]*(1-wet)+moved*wet,bead*fresh)+fresh*.035;
    changed=true;
   }
   if(changed)this.markLighting(x0-1,y0-1,x1+1,y1+1);
  }
  this.travelled+=length;
 }
 private markLighting(left:number,top:number,right:number,bottom:number){
  left=Math.max(0,left);top=Math.max(0,top);
  right=Math.min(this.ctx.canvas.width,right);bottom=Math.min(this.ctx.canvas.height,bottom);
  for(let ty=Math.floor(top/tileSize);ty*tileSize<bottom;ty++)for(let tx=Math.floor(left/tileSize);tx*tileSize<right;tx++){
   const key=ty*this.columns+tx,tile=this.tile(key,false);
   const x=Math.max(left,tile.x),y=Math.max(top,tile.y);
   const endX=Math.min(right,tile.x+tile.pixels.width),endY=Math.min(bottom,tile.y+tile.pixels.height);
   const old=this.dirty.get(key),x0=Math.min(x,old?.x??x),y0=Math.min(y,old?.y??y);
   this.dirty.set(key,{x:x0,y:y0,width:Math.max(endX,old?old.x+old.width:0)-x0,height:Math.max(endY,old?old.y+old.height:0)-y0});
  }
 }
 private light(){
  for(const [key,rect] of this.dirty){
   const old=this.bounds,x=Math.min(rect.x,old?.x??rect.x),y=Math.min(rect.y,old?.y??rect.y);
   this.bounds={x,y,width:Math.max(rect.x+rect.width,old?old.x+old.width:0)-x,
    height:Math.max(rect.y+rect.height,old?old.y+old.height:0)-y};
   const t=this.tile(key,true),{data,width,height}=t.pixels;
   const x0=rect.x-t.x,y0=rect.y-t.y,x1=x0+rect.width,y1=y0+rect.height;
   for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const offset=y*width+x,j=offset*4,k=offset*5;
    const d=t.pigment,h=d[k+4],px=t.x+x,py=t.y+y;
    const left=x?d[k-1]:this.height(px-1,py),right=x+1<width?d[k+9]:this.height(px+1,py);
    const up=y?d[k-width*5+4]:this.height(px,py-1),down=y+1<height?d[k+width*5+4]:this.height(px,py+1);
    const nx=(left-right)*1.7,ny=(up-down)*1.7,inv=1/Math.sqrt(1+nx*nx+ny*ny);
    const diffuse=1+.36*((-.49*nx-.46*ny+.74)*inv-.74);
    const peak=Math.max(0,(-.24*nx-.23*ny+.943)*inv),p2=peak*peak,p4=p2*p2,p8=p4*p4;
    const spec=h>.034?.58*p8*p8*p8:0;
    const shadow=h<.03?Math.min(.22,Math.max(up,left)*.19):0;
    const alpha=d[k+3]+(1-d[k+3])*shadow;
    for(let c=0;c<3;c++)data[j+c]=alpha?(d[k+c]*diffuse*(1-spec)+255*spec)*d[k+3]/alpha:0;
    data[j+3]=alpha*255;
   }
   this.ctx.putImageData(t.pixels,t.x,t.y,x0,y0,rect.width,rect.height);
  }
  this.dirty.clear();
 }
}

/** Reconcile ordinary paint and eraser changes with previously stored relief. */
export function refreshOilTiles(ctx:CanvasRenderingContext2D,old:OilTiles,rect?:RasterRegion){
 const output=new Map(old);
 for(const [key,t] of old){
  const {x,y,pixels}=t,{width,height}=pixels;
  if(rect&&(x>=rect.x+rect.width||x+width<=rect.x||y>=rect.y+rect.height||y+height<=rect.y))continue;
  const next=ctx.getImageData(x,y,width,height),a=pixels.data,b=next.data;
  let pigment:Float32Array|undefined;
  for(let j=0,i=0;j<b.length;j+=4,i+=5){
   if(a[j]===b[j]&&a[j+1]===b[j+1]&&a[j+2]===b[j+2]&&a[j+3]===b[j+3])continue;
   pigment??=t.pigment.slice();
   if(a[j]===b[j]&&a[j+1]===b[j+1]&&a[j+2]===b[j+2]&&a[j+3]>b[j+3])pigment[i+4]*=b[j+3]/a[j+3];
   else {pigment[i]=b[j];pigment[i+1]=b[j+1];pigment[i+2]=b[j+2];pigment[i+4]=0;}
   pigment[i+3]=b[j+3]/255;
  }
  if(pigment)output.set(key,{x,y,pixels:next,pigment});
 }
 return output;
}
